import { httpErrors } from "@fastify/sensible";
import {
    and,
    eq,
    exists,
    gt,
    ilike,
    isNotNull,
    isNull,
    not,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    projectTable as p,
    conversationTable as c,
    conversationContentTable as content,
    projectContactTable as contact,
    projectContentTranslationTable as pt,
    conversationContentTranslationTable as ct,
    projectOrganizationOwnershipTable as ownership,
    organizationTable as org,
    organizationLocalizationTable as localized,
    conversationEmailUpdateUserProjectPreferenceTable as projects,
    conversationEmailUpdateUserConversationPreferenceTable as activities,
    conversationEmailUpdateUserGlobalSettingTable as settings,
    emailTable,
} from "@/shared-backend/schema.js";
import {
    emailAvailabilityConditions,
    lockUser,
} from "./conversationEmailUpdate.js";
import { disableProject } from "./conversationEmailUpdateAction.js";
import { recordEmailReceipt } from "./emailPreferenceReceipt.js";
import { publishedConversation } from "./participantConversationAccess.js";
import { resolveProjectLink } from "./projectLinks.js";
import { normalizeContactEmail } from "./projectEmailContact.js";

interface Reader {
    db: PostgresJsDatabase;
    userId: string;
    sendingEnabled: boolean;
}
type Request = z.infer<typeof Dto.emailSettingsReadRequest>;
type Save = z.infer<typeof Dto.emailSettingsSaveRequest>;
const pageSize = 20;

async function account({ db, userId }: Reader) {
    const [pause, emails] = await Promise.all([
        db
            .select({ at: settings.pausedAt })
            .from(settings)
            .where(eq(settings.userId, userId)),
        db
            .select({ id: emailTable.id })
            .from(emailTable)
            .where(
                and(
                    eq(emailTable.userId, userId),
                    eq(emailTable.type, "primary"),
                    eq(emailTable.isDeleted, false),
                ),
            )
            .limit(1),
    ]);
    return { paused: pause.at(0)?.at != null, verified: emails.length > 0 };
}

// Account-scoped handles are neither participant invitations nor management
// addresses. Always check access independently, including on a later write.
async function preferenceRows({
    db,
    userId,
    sendingEnabled,
    request,
    onlyKey,
}: Reader & { request: Request; onlyKey?: string }) {
    const { target, language, filter, cursor } = request;
    const projectKey = sql<string>`encode(sha256(convert_to(${p.slugId} || ${userId}::text, 'UTF8')), 'hex')`;
    const activityKey = sql<string>`encode(sha256(convert_to(${c.slugId} || ${userId}::text, 'UTF8')), 'hex')`;
    const activity = target.kind === "activity" || target.kind === "group";
    const key = activity ? activityKey : projectKey;
    const projectTitle = sql<string>`coalesce(${pt.translatedTitle},${p.title})`;
    const activityTitle = sql<string>`coalesce(${ct.translatedTitle},${content.title})`;
    const saved = or(
        isNotNull(projects.enabled),
        exists(
            db
                .select({ id: activities.conversationId })
                .from(activities)
                .innerJoin(c, eq(c.id, activities.conversationId))
                .where(
                    and(
                        eq(c.projectId, p.id),
                        eq(activities.userId, userId),
                        isNotNull(activities.enabled),
                        isNull(c.deletedAt),
                    ),
                ),
        ),
    );
    let access: SQL | undefined;
    switch (target.kind) {
        case "activity":
            access = eq(c.slugId, target.conversationSlugId);
            break;
        case "project": {
            const project = await resolveProjectLink({
                db,
                reference: target.projectAddress,
            });
            if (!project) return [];
            access = eq(p.id, project.projectId);
            break;
        }
        case "account":
            access = saved;
            break;
        case "group":
            access = and(saved, eq(projectKey, target.projectKey));
            break;
    }
    const available = emailAvailabilityConditions({ db });
    const configured = and(
        isNotNull(c.id),
        available.feature_available,
        not(available.safety_blocked),
        or(
            eq(c.conversationEmailUpdateEnabledOverride, true),
            and(
                isNull(c.conversationEmailUpdateEnabledOverride),
                eq(p.conversationEmailUpdateDefaultEnabled, true),
            ),
        ),
    );
    const pattern = `%${request.search.replace(/[\\_%]/g, "\\$&")}%`;
    const effective = sql<boolean>`coalesce(${activities.enabled},${projects.enabled},false)`;
    const choice = activity ? activities.enabled : projects.enabled;
    const visible = or(
        and(eq(p.directoryVisibility, "listed"), eq(c.isIndexed, true)),
        isNotNull(activities.enabled),
    );
    const match = activity
        ? ilike(activityTitle, pattern)
        : or(
              ilike(projectTitle, pattern),
              and(visible, ilike(activityTitle, pattern)),
              exists(
                  db
                      .select({ id: ownership.id })
                      .from(ownership)
                      .innerJoin(org, eq(org.id, ownership.organizationId))
                      .leftJoin(
                          localized,
                          and(
                              eq(localized.organizationId, org.id),
                              eq(localized.languageCode, language),
                          ),
                      )
                      .where(
                          and(
                              eq(ownership.projectId, p.id),
                              isNull(ownership.deletedAt),
                              eq(org.directoryVisibility, "listed"),
                              isNull(org.deletedAt),
                              or(
                                  ilike(org.displayName, pattern),
                                  ilike(localized.displayName, pattern),
                              ),
                          ),
                      ),
              ),
          );
    const rows = await db
        .select({
            key,
            projectKey,
            projectId: p.id,
            contactEmail: contact.email,
            conversationId: activity ? c.id : sql<null>`null`,
            title: activity ? activityTitle : projectTitle,
            projectTitle,
            choice,
            enabled: activity
                ? effective
                : sql<boolean>`coalesce(${projects.enabled},false)`,
            available: sql<boolean>`coalesce(bool_or(${configured}),false)`,
        })
        .from(p)
        .leftJoin(c, and(eq(c.projectId, p.id), publishedConversation))
        .leftJoin(content, eq(content.id, c.currentContentId))
        .leftJoin(
            contact,
            and(eq(contact.projectId, p.id), isNull(contact.deletedAt)),
        )
        .leftJoin(
            pt,
            and(
                eq(pt.projectContentId, p.currentContentId),
                eq(pt.displayLanguageCode, language),
                isNull(pt.deletedAt),
            ),
        )
        .leftJoin(
            ct,
            and(
                eq(ct.conversationContentId, c.currentContentId),
                eq(ct.displayLanguageCode, language),
            ),
        )
        .leftJoin(
            projects,
            and(eq(projects.projectId, p.id), eq(projects.userId, userId)),
        )
        .leftJoin(
            activities,
            and(
                eq(activities.conversationId, c.id),
                eq(activities.userId, userId),
            ),
        )
        .where(
            and(
                access,
                isNull(p.deletedAt),
                activity ? isNotNull(content.id) : undefined,
                target.kind === "group" ? visible : undefined,
                onlyKey ? eq(key, onlyKey) : undefined,
                cursor ? gt(key, cursor) : undefined,
            ),
        )
        .groupBy(
            p.id,
            p.title,
            pt.translatedTitle,
            contact.email,
            projects.enabled,
            ...(activity
                ? [c.id, activities.enabled, ct.translatedTitle, content.title]
                : []),
        )
        .having(
            and(
                request.search ? sql`bool_or(${match})` : undefined,
                filter === "all"
                    ? undefined
                    : sql`bool_or(${activity ? eq(effective, filter === "on") : or(eq(projects.enabled, filter === "on"), eq(activities.enabled, filter === "on"))})`,
            ),
        )
        .orderBy(key)
        .limit(pageSize + 1);
    return rows.map(({ contactEmail, ...row }) => ({
        ...row,
        activity,
        available:
            sendingEnabled &&
            row.available &&
            normalizeContactEmail(contactEmail) !== undefined,
    }));
}

export async function readEmailSettings(
    params: Reader & { request: Request },
): Promise<z.infer<typeof Dto.emailSettingsReadResponse>> {
    const reader = { ...params, db: getPrimaryDatabase(params.db) };
    const [state, rows] = await Promise.all([
        account(reader),
        preferenceRows(reader),
    ]);
    return {
        ...state,
        next: rows.length > pageSize ? rows.at(pageSize - 1)?.key : undefined,
        items: rows
            .slice(0, pageSize)
            .map(({ projectId: _p, conversationId: _c, choice, ...row }) => ({
                ...row,
                choice: choice === null ? "inherit" : choice ? "on" : "off",
            })),
    };
}

export async function saveEmailSettings({
    db,
    userId,
    sendingEnabled,
    request,
}: Reader & { request: Save }) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const { target, change, reference, resume } = request;
        const reader = { db: tx, userId, sendingEnabled };
        const now = new Date();
        await lockUser({ db: tx, userId });
        const state = await account(reader);
        const confirmed = { confirmed: true };
        const setGlobal = async (paused: boolean) => {
            const values = { pausedAt: paused ? now : null, updatedAt: now };
            await tx
                .insert(settings)
                .values({ userId, ...values })
                .onConflictDoUpdate({ target: settings.userId, set: values });
        };
        if (change.kind === "global") {
            if (!change.paused && !resume) throw httpErrors.conflict();
            await setGlobal(change.paused);
        } else {
            const row = (
                await preferenceRows({
                    ...reader,
                    onlyKey: change.key,
                    request: {
                        target,
                        language: "en",
                        filter: "all",
                        search: "",
                    },
                })
            ).at(0);
            if (row?.activity !== (change.kind === "activity"))
                throw httpErrors.notFound();
            if (change.value === "on") {
                if (!state.verified || !row.available)
                    throw httpErrors.forbidden();
                if (state.paused && !resume) throw httpErrors.conflict();
                if (state.paused) await setGlobal(false);
            }
            const { projectId, conversationId } = row;
            const choice = { choiceSource: "settings" as const, choiceAt: now };
            if (change.kind === "project") {
                if (change.value === "unsubscribe")
                    await disableProject({ db: tx, userId, projectId, now });
                else {
                    const values = {
                        ...choice,
                        enabled: change.value === "on",
                    };
                    await tx
                        .insert(projects)
                        .values({ userId, projectId, ...values })
                        .onConflictDoUpdate({
                            target: [projects.userId, projects.projectId],
                            set: values,
                        });
                }
            } else {
                if (conversationId === null) throw httpErrors.notFound();
                const values = {
                    ...choice,
                    enabled:
                        change.value === "inherit"
                            ? null
                            : change.value === "on",
                };
                await tx
                    .insert(activities)
                    .values({ userId, conversationId, ...values })
                    .onConflictDoUpdate({
                        target: [activities.userId, activities.conversationId],
                        set: values,
                    });
            }
        }
        await recordEmailReceipt({ db: tx, userId, reference });
        return confirmed;
    });
}
