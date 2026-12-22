import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { conversationTable } from "@/shared-backend/schema.js";
import { httpErrors } from "@fastify/sensible";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import {
    getCommunityResultsRestriction,
    type CommunityResultsVisibility,
} from "./communityResultsRestriction.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { queueResultsChangeEvent } from "./realtimeEventOutbox.js";
import { loadSurveyActivity } from "./activitySurveyAccess.js";

export { getCommunityResultsRestriction, type CommunityResultsVisibility };

export async function readCommunityResultsRestriction({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<Exclude<CommunityResultsVisibility, "everyone"> | undefined> {
    const primary = getPrimaryDatabase(db);
    const activity = (
        await primary
            .select({
                visibility: conversationTable.communityResultsVisibility,
                isClosed: conversationTable.isClosed,
            })
            .from(conversationTable)
            .where(
                and(
                    eq(conversationTable.slugId, conversationSlugId),
                    readableAnalysisConversationCondition(primary),
                ),
            )
    ).at(0);
    // Let existing readers handle missing activities and null (legacy) settings.
    return activity === undefined
        ? undefined
        : getCommunityResultsRestriction(activity);
}

export async function requirePublicCommunityResults(
    params: Parameters<typeof readCommunityResultsRestriction>[0],
): Promise<void> {
    if ((await readCommunityResultsRestriction(params)) !== undefined) {
        throw httpErrors.forbidden(
            "Community results are not available to this viewer",
        );
    }
}

/** Source workflows use a conservative binary projection until they support
 * their own explicit disclosure policy. Closing alone does not permit public copies. */
export function gatheringSourceVisibility(
    visibility: CommunityResultsVisibility,
): "everyone" | "facilitators" {
    return visibility === "everyone" ? "everyone" : "facilitators";
}

interface ManageResultsVisibilityProps<
    Visibility extends CommunityResultsVisibility,
> {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string;
    change?: { expected: Visibility; visibility: Visibility };
}

async function manageActivityResultsVisibility({
    db,
    conversationSlugId,
    userId,
    change,
    method,
}: ManageResultsVisibilityProps<CommunityResultsVisibility> & {
    method: "qv" | "comparisons" | "mapping";
}) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const authorize = async () => {
            await requireConversationCapabilityBySlug({
                db: tx,
                conversationSlugId,
                userId,
                capability: "conversation_edit",
            });
        };
        await authorize();
        const query = tx
            .select({
                id: conversationTable.id,
                visibility: conversationTable.communityResultsVisibility,
            })
            .from(conversationTable)
            .where(
                and(
                    eq(conversationTable.slugId, conversationSlugId),
                    method === "mapping"
                        ? eq(conversationTable.conversationType, "polis")
                        : eq(conversationTable.prioritizationType, method),
                    readableAnalysisConversationCondition(tx),
                ),
            );
        const activity = (
            await (change === undefined ? query : query.for("no key update"))
        ).at(0);
        if (activity === undefined) throw httpErrors.notFound();
        const visibility =
            activity.visibility ??
            (method === "qv" ? "while_closed" : "everyone");
        if (change === undefined) return { visibility };
        // A competing visibility or membership change may have won the row lock.
        await authorize();
        const current = await loadSurveyActivity({ db: tx, userId, conversationSlugId });
        if (current.activity.moderation === "lock") throw httpErrors.forbidden();
        if (visibility !== change.expected) {
            throw httpErrors.conflict("Results visibility was changed");
        }
        await tx
            .update(conversationTable)
            .set({ communityResultsVisibility: change.visibility })
            .where(eq(conversationTable.id, activity.id));
        if (visibility !== change.visibility)
            await queueResultsChangeEvent({
                db: tx,
                conversationSlugId,
                eventType: "conversation_results_visibility_updated",
            });
        return { visibility: change.visibility };
    });
}

export async function manageComparisonResultsVisibility(
    props: ManageResultsVisibilityProps<CommunityResultsVisibility>,
): Promise<z.infer<typeof Dto.communityResultsVisibilityResponse>> {
    return await manageActivityResultsVisibility({
        ...props,
        method: "comparisons",
    });
}

export async function manageMappingResultsVisibility(
    props: ManageResultsVisibilityProps<CommunityResultsVisibility>,
): Promise<z.infer<typeof Dto.communityResultsVisibilityResponse>> {
    return await manageActivityResultsVisibility({
        ...props,
        method: "mapping",
    });
}

export async function manageQvResultsVisibility(
    props: ManageResultsVisibilityProps<
        z.infer<typeof Dto.qvResultsVisibility>
    >,
): Promise<z.infer<typeof Dto.qvResultsVisibilityResponse>> {
    const { visibility } = await manageActivityResultsVisibility({
        ...props,
        method: "qv",
    });
    return {
        visibility:
            visibility === "facilitators_only" ? visibility : "while_closed",
    };
}
