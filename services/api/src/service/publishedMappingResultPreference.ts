import { httpErrors } from "@fastify/sensible";
import { and, eq, exists, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import type { Dto } from "@/shared/types/dto.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationModerationTable,
    conversationTable,
    projectTable,
} from "@/shared-backend/schema.js";
import { setClosedAnalysisInputMode } from "./closedAnalysisSelection.js";
import { canAccessProject, publishedSource } from "./draftManagementAccess.js";
import { getOpinionGroupAnalysisSelection } from "./opinionGroupAnalysis.js";

type Preference = z.infer<typeof Dto.publishedMappingResultPreference>;
type SaveRequest = z.infer<typeof Dto.savePublishedMappingResultPreference>;

interface Scope {
    db: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
}

function mappingCondition({ db, userId, conversationSlugId }: Scope) {
    return and(
        eq(conversationTable.slugId, conversationSlugId),
        eq(conversationTable.conversationType, "polis"),
        publishedSource,
        canAccessProject({
            db,
            userId,
            roles: organizationRolesWithCapability("conversation_edit"),
        }),
    );
}

async function loadPreference(scope: Scope) {
    const { db, conversationSlugId } = scope;
    const row = (
        await db
            .select({
                id: conversationTable.id,
                defaultUsesLiveInputs:
                    conversationTable.defaultClosedAnalysisUsesLiveInputs,
                lifecycleVersion: conversationTable.voteBufferEpoch,
                isClosed: conversationTable.isClosed,
                isLocked: exists(
                    db
                        .select({ id: conversationModerationTable.id })
                        .from(conversationModerationTable)
                        .where(
                            and(
                                eq(
                                    conversationModerationTable.conversationId,
                                    conversationTable.id,
                                ),
                                eq(
                                    conversationModerationTable.moderationAction,
                                    "lock",
                                ),
                                isNull(conversationModerationTable.deletedAt),
                            ),
                        ),
                ).mapWith(Boolean),
            })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .where(mappingCondition(scope))
    ).at(0);
    if (!row) throw httpErrors.notFound();
    const selection = row.isClosed
        ? (await getOpinionGroupAnalysisSelection({ db, conversationSlugId }))
              .closedAnalysisSelection
        : undefined;
    const preference: Preference = {
        version: {
            lifecycleVersion: row.lifecycleVersion,
            isClosed: row.isClosed,
            scope: selection?.isSwitchable ? "current_and_future" : "future",
            defaultInputMode: row.defaultUsesLiveInputs ? "live" : "closing",
            selectionRevision: selection?.selectionRevision,
        },
        isLocked: row.isLocked,
        currentResult: selection && {
            status: selection.status,
            servedInputMode: selection.servedInputMode,
            requestedInputMode:
                selection.status === "ready"
                    ? selection.servedInputMode
                    : selection.requestedInputMode,
        },
    };
    return { row, selection, preference };
}

export async function readPublishedMappingResultPreference(scope: Scope) {
    return await getPrimaryDatabase(scope.db).transaction(
        async (tx) => (await loadPreference({ ...scope, db: tx })).preference,
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function savePublishedMappingResultPreference({
    db,
    userId,
    request,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: SaveRequest;
}) {
    const { conversationSlugId, expected, inputMode } = request;
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const scope = { db: tx, userId, conversationSlugId };
        const locked = await tx
            .select({ id: conversationTable.id })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .where(mappingCondition(scope))
            .for("no key update", { of: conversationTable });
        if (!locked.length) throw httpErrors.notFound();

        const { row, selection, preference } = await loadPreference(scope);
        const { version } = preference;
        if (
            preference.isLocked ||
            expected.lifecycleVersion !== version.lifecycleVersion ||
            expected.isClosed !== version.isClosed ||
            expected.scope !== version.scope ||
            expected.defaultInputMode !== version.defaultInputMode ||
            expected.selectionRevision !== version.selectionRevision
        )
            throw httpErrors.conflict();

        if (selection?.isSwitchable) {
            await setClosedAnalysisInputMode({
                db: tx,
                userId,
                request: {
                    conversationSlugId,
                    closeId: selection.closeId,
                    selectionRevision: selection.selectionRevision,
                    inputMode,
                },
            });
        }
        if (inputMode !== version.defaultInputMode) {
            await tx
                .update(conversationTable)
                .set({
                    defaultClosedAnalysisUsesLiveInputs: inputMode === "live",
                })
                .where(eq(conversationTable.id, row.id));
        }
        return (await loadPreference(scope)).preference;
    });
}
