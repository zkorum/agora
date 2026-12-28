import {
    and,
    count,
    eq,
    inArray,
    isNull,
    lte,
    ne,
    not,
    notExists,
    notInArray,
    or,
    sql,
} from "drizzle-orm";
import { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import {
    conversationTable as activity,
    conversationContentTable as content,
    inboxEventTable as event,
    notificationTable,
    organizationMembershipTable as member,
    organizationTable as org,
    projectOrganizationOwnershipTable as owner,
    projectTable as project,
    projectContentTable as projectContent,
    userTable,
} from "@/shared-backend/schema.js";
import { activeManagementAccount } from "./authUtil.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { getProjectIdsWithCapability } from "./projectAccess.js";

type Entry = typeof event.$inferInsert;
type Page = z.infer<typeof Dto.fetchInboxResponse>;
type Notice = Extract<
    Page["notificationList"][number],
    { type: "inbox_event" }
>;
type Source = NonNullable<Page["sources"]>[number];
type Personal =
    | "membership_removed"
    | "role_changed"
    | "invitation_accepted"
    | "invitation_declined"
    | "access_gained"
    | "access_lost";
const personal: ReadonlySet<Entry["kind"]> = new Set<Personal>([
    "membership_removed",
    "role_changed",
    "invitation_accepted",
    "invitation_declined",
    "access_gained",
    "access_lost",
]);

export const inboxPageSize = 20;

async function write({
    tx,
    entries,
}: {
    tx: PostgresTransaction;
    entries: Entry[];
}) {
    if (!entries.length) return;
    await tx
        .insert(event)
        .values(
            entries.map((entry) => ({
                ...entry,
                sourceKey:
                    entry.sourceKey.startsWith("settings:") ||
                    entry.kind === "role_changed"
                        ? sql`concat(${entry.sourceKey}::text, ':', txid_current())`
                        : entry.sourceKey,
            })),
        )
        .onConflictDoUpdate({
            target: [event.userId, event.sourceKey],
            set: {
                id: sql`excluded.id`,
                kind: sql`excluded.kind`,
                createdAt: sql`excluded.created_at`,
                isRead: false,
                previousRole: sql`excluded.previous_role`,
                role: sql`excluded.role`,
                organizationId: sql`excluded.organization_id`,
            },
        });
}

export async function recordPersonalEvent({
    tx,
    actorId,
    entry,
}: {
    tx: PostgresTransaction;
    actorId: string;
    entry: Entry & { kind: Personal };
}) {
    if (actorId !== entry.userId) await write({ tx, entries: [entry] });
}

export async function recordDefaultChanges({
    tx,
    actorId,
    projectId,
    participation,
    approval,
}: {
    tx: PostgresTransaction;
    actorId: string;
    projectId: number;
    participation: boolean;
    approval: boolean;
}) {
    if (!participation && !approval) return;
    const inherited = await tx
        .select({ source: activity.participationModeSettingsSource })
        .from(activity)
        .innerJoin(project, eq(project.id, activity.projectId))
        .where(
            and(
                eq(activity.projectId, projectId),
                publishedConversation,
                or(
                    participation
                        ? eq(
                              activity.participationModeSettingsSource,
                              "project_inherited",
                          )
                        : undefined,
                    approval
                        ? and(
                              isNull(activity.preModerationEnabledOverride),
                              or(
                                  isNull(activity.prioritizationType),
                                  ne(activity.prioritizationType, "qv"),
                              ),
                          )
                        : undefined,
                ),
            ),
        )
        .limit(1);
    const row = inherited.at(0);
    if (row)
        await recordProjectEvent({
            tx,
            actorId,
            projectId,
            kind:
                participation && row.source === "project_inherited"
                    ? "participation_changed"
                    : "approval_changed",
        });
}

export async function recordProjectEvent({
    tx,
    actorId,
    projectId,
    conversationId,
    organizationId,
    kind,
    excludeUserId,
}: {
    tx: PostgresTransaction;
    actorId: string;
    projectId: number;
    conversationId?: number;
    organizationId?: number;
    excludeUserId?: string | null;
    kind: Exclude<Entry["kind"], Personal>;
}) {
    const ownership = kind === "owner_added" || kind === "owner_removed";
    const users = await tx
        .select({
            userId: member.userId,
            organizationId: member.organizationId,
        })
        .from(member)
        .innerJoin(
            userTable,
            and(eq(userTable.id, member.userId), activeManagementAccount()),
        )
        .innerJoin(
            org,
            and(eq(org.id, member.organizationId), isNull(org.deletedAt)),
        )
        .where(
            and(
                isNull(member.deletedAt),
                ne(member.userId, actorId),
                excludeUserId ? ne(member.userId, excludeUserId) : undefined,
                inArray(
                    member.role,
                    organizationRolesWithCapability("conversation_moderate"),
                ),
                or(
                    inArray(
                        member.organizationId,
                        tx
                            .select({ id: owner.organizationId })
                            .from(owner)
                            .where(
                                and(
                                    eq(owner.projectId, projectId),
                                    isNull(owner.deletedAt),
                                ),
                            ),
                    ),
                    ownership && organizationId
                        ? eq(member.organizationId, organizationId)
                        : undefined,
                ),
                kind === "published" && conversationId
                    ? notExists(
                          tx
                              .select({ id: notificationTable.id })
                              .from(notificationTable)
                              .where(
                                  and(
                                      eq(
                                          notificationTable.userId,
                                          member.userId,
                                      ),
                                      eq(
                                          notificationTable.followUpConversationId,
                                          conversationId,
                                      ),
                                  ),
                              ),
                      )
                    : undefined,
            ),
        );
    const members = new Map<string, Set<number>>();
    for (const row of users) {
        const ids = members.get(row.userId) ?? new Set<number>();
        ids.add(row.organizationId);
        members.set(row.userId, ids);
    }
    const family = ownership
        ? `owner:${String(organizationId)}`
        : kind === "listed" || kind === "unlisted"
          ? "listing"
          : kind === "closed" || kind === "reopened"
            ? "status"
            : kind.endsWith("_changed")
              ? "settings"
              : kind;
    const source = `${family}:${String(projectId)}:${String(conversationId ?? 0)}`;
    const reversible = family === "listing" || family === "status" || ownership;
    const sourceKey = reversible
        ? `${source}:${String(Math.floor(Date.now() / 60_000))}`
        : source;
    const entries = Array.from(members, ([userId, ids]): Entry => {
        const access =
            ownership &&
            organizationId &&
            ids.size === 1 &&
            ids.has(organizationId);
        return {
            userId,
            projectId,
            conversationId,
            organizationId,
            sourceKey: access ? `access:${String(projectId)}` : sourceKey,
            kind: access
                ? kind === "owner_added"
                    ? "access_gained"
                    : "access_lost"
                : kind,
        };
    });
    await write({ tx, entries });
}

function visibleEvents({
    userId,
    projectIds,
}: {
    userId: string;
    projectIds: number[];
}) {
    return and(
        eq(event.userId, userId),
        or(
            isNull(event.projectId),
            and(
                eq(event.kind, "access_lost"),
                notInArray(event.projectId, projectIds),
            ),
            and(
                ne(event.kind, "access_lost"),
                isNull(project.deletedAt),
                inArray(event.projectId, projectIds),
                ne(projectContent.title, ""),
            ),
        ),
        or(isNull(event.conversationId), publishedConversation),
    );
}

interface EventScope {
    tx: PostgresTransaction;
    userId: string;
    projectIds: number[];
}

function unreadEventIds({
    tx,
    userId,
    projectIds,
    selection,
    eventId,
}: EventScope & {
    selection?: z.infer<typeof Dto.inboxSelection>;
    eventId?: string;
}) {
    const isPersonal = inArray(event.kind, [...personal]);
    return tx
        .select({ id: event.id })
        .from(event)
        .leftJoin(project, eq(project.id, event.projectId))
        .leftJoin(projectContent, activeProjectContent)
        .leftJoin(
            activity,
            and(
                eq(activity.id, event.conversationId),
                eq(activity.projectId, project.id),
            ),
        )
        .where(
            and(
                not(event.isRead),
                visibleEvents({ userId, projectIds }),
                eventId ? eq(event.id, eventId) : undefined,
                selection?.category === "personal" ? isPersonal : undefined,
                selection?.category === "projects"
                    ? not(isPersonal)
                    : undefined,
                selection?.projectSlugId || selection?.conversationSlugId
                    ? ne(event.kind, "access_lost")
                    : undefined,
                selection?.projectSlugId
                    ? eq(project.slugId, selection.projectSlugId)
                    : undefined,
                selection?.conversationSlugId
                    ? eq(activity.slugId, selection.conversationSlugId)
                    : undefined,
            ),
        );
}

export async function unreadEventCount(scope: EventScope) {
    const [row] = await scope.tx
        .select({ total: count() })
        .from(unreadEventIds(scope).as("unread_events"));
    return row.total;
}

export async function readInboxEvents({
    tx,
    userId,
    projectIds,
    page,
}: EventScope & {
    page?: {
        conversationSlugId?: string;
        projectSlugId?: string;
        lastSlugId?: string;
        cursor?: { time: number; id: number; slug: string };
    };
}) {
    const isPersonal = inArray(event.kind, [...personal]);
    const projectGroup = page?.projectSlugId
        ? event.projectId
        : sql`case when not ${isPersonal} then ${event.projectId} end`;
    const cursor = page?.cursor;
    const projectCursor = page?.lastSlugId?.startsWith("u:")
        ? page.lastSlugId
        : undefined;
    const cursorSide = cursor
        ? sql`(${event.createdAt} < ${new Date(cursor.time).toISOString()}::timestamp or
            (${event.createdAt} = ${new Date(cursor.time).toISOString()}::timestamp and
            (${cursor.id > 0} or ('event:' || ${event.id}) collate "C" < ${cursor.slug})))`
        : projectCursor
          ? sql`('u:' || to_char(${event.createdAt}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') || ':event:' || ${event.id}) collate "C" < ${projectCursor}`
          : sql`true`;
    const partition = sql`partition by ${isPersonal}, ${projectGroup},
        ${page?.conversationSlugId ? event.conversationId : sql`null`}, ${cursorSide}`;
    const visible = tx
        .select({
            id: event.id,
            position: (page
                ? sql<number>`row_number() over (${partition} order by ${event.createdAt} desc, ${event.id} desc)`
                : sql<number>`1`
            )
                .mapWith(Number)
                .as("position"),
            unread: (page
                ? sql<number>`count(*) filter (where not ${event.isRead}) over (${partition})`
                : sql<number>`(not ${event.isRead})::integer`
            )
                .mapWith(Number)
                .as("unread"),
        })
        .from(event)
        .leftJoin(project, eq(project.id, event.projectId))
        .leftJoin(projectContent, activeProjectContent)
        .leftJoin(
            activity,
            and(
                eq(activity.id, event.conversationId),
                eq(activity.projectId, project.id),
            ),
        )
        .where(visibleEvents({ userId, projectIds }))
        .as("visible_inbox_events");
    const rows = await tx
        .select({
            position: visible.position,
            unread: visible.unread,
            id: event.id,
            kind: event.kind,
            isRead: event.isRead,
            createdAt: event.createdAt,
            role: event.role,
            previousRole: event.previousRole,
            organizationName: org.displayName,
            projectId: event.projectId,
            projectSlugId: project.slugId,
            projectTitle: projectContent.title,
            conversationSlugId: activity.slugId,
            conversationTitle: content.title,
            prioritizationType: activity.prioritizationType,
        })
        .from(event)
        .innerJoin(visible, eq(visible.id, event.id))
        .leftJoin(
            org,
            and(eq(org.id, event.organizationId), isNull(org.deletedAt)),
        )
        .leftJoin(project, eq(project.id, event.projectId))
        .leftJoin(projectContent, activeProjectContent)
        .leftJoin(
            activity,
            and(
                eq(activity.id, event.conversationId),
                eq(activity.projectId, project.id),
            ),
        )
        .leftJoin(content, eq(content.id, activity.currentContentId))
        .where(lte(visible.position, inboxPageSize + 1));
    return rows.map((r) => {
        const lost = r.kind === "access_lost";
        const item: Notice = {
            type: "inbox_event",
            slugId: `event:${r.id}`,
            kind: r.kind,
            category: personal.has(r.kind) ? "personal" : "projects",
            isRead: r.isRead,
            createdAt: r.createdAt.toISOString(),
            role: r.role ?? undefined,
            previousRole: r.previousRole ?? undefined,
            organizationName: r.organizationName ?? undefined,
        };
        const source: Source | undefined =
            !lost && r.projectSlugId && r.projectTitle
                ? {
                      slugId: item.slugId,
                      projectSlugId: r.projectSlugId,
                      projectTitle: r.projectTitle,
                      canManage: true,
                      conversationSlugId: r.conversationSlugId ?? undefined,
                      conversationTitle: r.conversationTitle ?? undefined,
                      prioritizationType: r.prioritizationType ?? undefined,
                  }
                : undefined;
        return { item, source, unreadInGroup: r.position === 1 ? r.unread : 0 };
    });
}

export async function acknowledgeInboxEvents({
    tx,
    userId,
    selection,
    slugId,
}: {
    tx: PostgresTransaction;
    userId: string;
    selection?: z.infer<typeof Dto.inboxSelection>;
    slugId?: string;
}) {
    const projectIds = await getProjectIdsWithCapability({
        db: tx,
        userId,
        capability: "conversation_moderate",
    });
    const eventId = slugId
        ? z.uuid().safeParse(slugId.slice("event:".length)).data
        : undefined;
    if (slugId && (!eventId || slugId !== `event:${eventId}`)) return;
    if (selection?.category === "action") return;
    const ids = unreadEventIds({ tx, userId, projectIds, selection, eventId });
    await tx
        .update(event)
        .set({ isRead: true })
        .where(
            and(
                eq(event.userId, userId),
                not(event.isRead),
                inArray(event.id, ids),
            ),
        );
}
