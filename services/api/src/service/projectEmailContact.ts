import { httpErrors } from "@fastify/sensible";
import { and, eq, isNotNull, isNull, ne, or } from "drizzle-orm";
import type { ParticipationMode } from "@/shared/participationMode.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { conversationTable, projectTable } from "@/shared-backend/schema.js";
import { normalizeEmail, zodEmail } from "@/shared/types/zod-email.js";

// Only the active project contact can supply Reply-To. A verified account
// address is a private delivery destination, even for a sole project owner.
export function normalizeContactEmail(email: string | null | undefined) {
    if (email == null) return undefined;
    return zodEmail.safeParse(normalizeEmail(email)).data;
}

interface ProjectScope {
    db: PostgresJsDatabase;
    projectId: number;
}

/** Management authoring requires full reach. Vue also offers partial reach. */
export function requireEmailParticipation({
    enabled,
    participationMode,
}: {
    enabled: boolean;
    participationMode: ParticipationMode;
}) {
    if (enabled && participationMode !== "email_verification")
        throw httpErrors.badRequest("Email updates require email verification");
}

/** Only the two mixed inheritance cases can diverge from a valid project default. */
export async function requireCompatibleEmailDefaults({
    db,
    projectId,
    enablingUpdates,
    participationMode,
}: ProjectScope & { enablingUpdates: boolean; participationMode: ParticipationMode }) {
    const activity = conversationTable;
    const conflict = or(
        enablingUpdates
            ? and(
                  isNull(activity.conversationEmailUpdateEnabledOverride),
                  eq(
                      activity.participationModeSettingsSource,
                      "conversation_override",
                  ),
                  ne(activity.participationMode, "email_verification"),
              )
            : undefined,
        participationMode !== "email_verification"
            ? and(
                  eq(activity.conversationEmailUpdateEnabledOverride, true),
                  eq(
                      activity.participationModeSettingsSource,
                      "project_inherited",
                  ),
              )
            : undefined,
    );
    if (!conflict) return;
    const blocked = await db
        .select({ id: activity.id })
        .from(activity)
        .where(
            and(
                eq(activity.projectId, projectId),
                isNull(activity.deletedAt),
                isNotNull(activity.currentContentId),
                conflict,
            ),
        )
        .limit(1);
    if (blocked.length)
        throw httpErrors.conflict("An activity needs email verification");
}

export function explicitlyEnabledConversations({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number | typeof projectTable.id;
}) {
    return db
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                eq(
                    conversationTable.conversationEmailUpdateEnabledOverride,
                    true,
                ),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
            ),
        );
}

export async function hasExplicitlyEnabledConversation(
    scope: ProjectScope,
): Promise<boolean> {
    const rows = await explicitlyEnabledConversations(scope).limit(1);
    return rows.length > 0;
}

// Only a write forces a stale SERIALIZABLE project edit to conflict.
export async function recordEmailDependencyChange({
    db,
    projectId,
}: {
    db: PostgresTransaction;
    projectId: number;
}) {
    await db
        .update(projectTable)
        .set({ updatedAt: new Date() })
        .where(eq(projectTable.id, projectId));
}
