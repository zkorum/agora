import {
    and,
    count,
    eq,
    inArray,
    isNull,
    ne,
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

export async function unreadEventCount({
    tx,
    userId,
    projectIds,
}: {
    tx: PostgresTransaction;
    userId: string;
    projectIds: number[];
}) {
    const [row] = await tx
        .select({ total: count() })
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
            and(eq(event.isRead, false), visibleEvents({ userId, projectIds })),
        );
    return row.total;
}

export async function readInboxEvents({
    tx,
    userId,
    projectIds,
    eventId,
}: {
    tx: PostgresTransaction;
    userId: string;
    projectIds: number[];
    eventId?: string;
}) {
    const rows = await tx
        .select({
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
        .where(
            and(
                visibleEvents({ userId, projectIds }),
                eventId ? eq(event.id, eventId) : undefined,
            ),
        );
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
        return { item, source, id: r.id };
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
    if (slugId && !eventId) return;
    const events = await readInboxEvents({ tx, userId, projectIds, eventId });
    const ids = events
        .filter(
            ({ item, source }) =>
                !item.isRead &&
                (!slugId || item.slugId === slugId) &&
                (!selection ||
                    selection.category === "all" ||
                    selection.category === item.category) &&
                (!selection?.projectSlugId ||
                    selection.projectSlugId === source?.projectSlugId) &&
                (!selection?.conversationSlugId ||
                    selection.conversationSlugId ===
                        source?.conversationSlugId),
        )
        .map((e) => e.id);
    if (ids.length)
        await tx
            .update(event)
            .set({ isRead: true })
            .where(and(eq(event.userId, userId), inArray(event.id, ids)));
}
