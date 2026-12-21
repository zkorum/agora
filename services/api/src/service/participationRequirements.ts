import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray } from "drizzle-orm";
import { participationIssue } from "@/shared/participationRequirements.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    conversationTable,
    gatheringConfigTable,
    rankingItemTable,
    userTable,
} from "@/shared-backend/schema.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import { eligibleGatheringResponseVersions } from "./gatheringEligibility.js";
import { eligibleMappingOpinions } from "./linkedMappingOpinions.js";

/** Check the final state under the activity lock. Never gate participant withdrawals or moderation. */
export async function requireUsableActivity({
    tx,
    conversationId,
    closedSeedEdit = false,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    closedSeedEdit?: boolean;
}) {
    const settings = await fetchCurrentConversationTypeSettings({
        db: tx,
        conversationId,
    });
    const { presentation, participantStatements } = settings;
    // While closed, an editor can still enable submissions to recover a
    // short seed list, except on comparisons derived from a Gathering.
    if (participantStatements.supported && (participantStatements.enabled || closedSeedEdit))
        return settings;
    if (presentation.conversationType === "gathering") {
        const configs = await tx
            .select({ enabled: gatheringConfigTable.allowNewResponses })
            .from(conversationTable)
            .innerJoin(
                gatheringConfigTable,
                eq(
                    gatheringConfigTable.id,
                    conversationTable.gatheringConfigId,
                ),
            )
            .where(eq(conversationTable.id, conversationId));
        const config = configs.at(0);
        if (!config) throw httpErrors.notFound();
        if (config.enabled) return settings;
        const eligible = eligibleGatheringResponseVersions({
            db: tx,
            conversationId,
        });
        const responses = await tx
            .select({ id: eligible.id })
            .from(eligible)
            .limit(1);
        if (
            participationIssue({
                method: "gathering",
                count: responses.length,
                allowSubmissions: false,
            })
        )
            throw httpErrors.unprocessableEntity(
                "Select a response or allow additional participants",
            );
        return settings;
    }
    if (presentation.conversationType === "polis") {
        const eligible = eligibleMappingOpinions({ tx, conversationId });
        const statements = await tx
            .select({ id: eligible.id })
            .from(eligible)
            .limit(1);
        if (
            participationIssue({
                method: "polis",
                count: statements.length,
                allowSubmissions: false,
            })
        )
            throw httpErrors.unprocessableEntity(
                "Add a statement or allow participant statements",
            );
        return settings;
    }
    const candidates = await tx
        .select({ id: rankingItemTable.id })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                currentRankingItemSourceCondition(),
                presentation.prioritizationType === "comparisons"
                    ? inArray(rankingItemTable.lifecycleStatus, [
                          "active",
                          "in_progress",
                      ])
                    : undefined,
            ),
        )
        .limit(presentation.prioritizationType === "comparisons" ? 2 : 1);
    const issue = participationIssue({
        method: presentation.prioritizationType,
        count: candidates.length,
        allowSubmissions: false,
    });
    if (issue)
        throw httpErrors.unprocessableEntity(
            issue === "qv"
                ? "Add a statement for quadratic voting"
                : "Add two statements or allow participant statements",
        );
    return settings;
}
