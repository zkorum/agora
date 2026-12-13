import { httpErrors } from "@fastify/sensible";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { conversationTable } from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import type { ResolveOpinionDisplayContentPreferences } from "./comment.js";
import {
    readMappingFrame,
    readAnalysisFrameManifest,
    readAnalysisFrameDescriptions,
} from "./comment.js";
import {
    mappingDescriptionCursor,
    parseMappingDescriptionCursor,
} from "./mappingDescriptionCursor.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { readMappingTimeline, surveyFrame } from "./mappingTimeline.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";

interface MappingReader {
    db: PostgresJsDatabase;
    displayLanguage: string;
    audience:
        | { kind: "participant"; userId?: string }
        | { kind: "management"; userId: string };
}

async function mappingAccess({
    tx,
    conversationSlugId,
    audience,
}: {
    tx: PostgresTransaction;
    conversationSlugId: string;
    audience: MappingReader["audience"];
}) {
    const rows = await tx
        .select({
            visibility: conversationTable.communityResultsVisibility,
            isClosed: conversationTable.isClosed,
        })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.conversationType, "polis"),
                readableAnalysisConversationCondition(tx),
            ),
        );
    const conversation = rows.at(0);
    if (!conversation) throw httpErrors.notFound();
    if (audience.kind === "management") {
        await requireConversationCapabilityBySlug({
            db: tx,
            userId: audience.userId,
            conversationSlugId,
            capability: "conversation_view_restricted_survey",
        });
    }
    return {
        isClosed: conversation.isClosed,
        restriction:
            audience.kind === "participant"
                ? getCommunityResultsRestriction(conversation)
                : undefined,
    };
}

// A paused live frame need not be a retained checkpoint. Revalidate the
// published candidate and audience, and never enqueue work from a cursor.
export async function readMappingReportLabels({
    db,
    conversationSlugId,
    descriptionCursor,
    displayLanguage,
    audience,
}: z.infer<typeof Dto.mappingReportLabelsRequest> & MappingReader) {
    const frameKey = parseMappingDescriptionCursor(descriptionCursor);
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const access = await mappingAccess({
                tx,
                conversationSlugId,
                audience,
            });
            if (access.restriction) throw httpErrors.forbidden();
            const result = await readAnalysisFrameDescriptions({
                db: tx,
                conversationSlugId,
                frameKey,
                displayLanguage,
            });
            const { labels, groupDescriptionDisplay } = result.groupLabels;
            return { labels, groupDescriptionDisplay };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readMappingReport({
    db,
    conversationSlugId,
    analysisView,
    checkpointSlugId,
    displayLanguage,
    audience,
    resolveDisplayContentPreferences,
}: z.infer<typeof Dto.mappingReportRequest> &
    MappingReader & {
        resolveDisplayContentPreferences: ResolveOpinionDisplayContentPreferences;
    }): Promise<z.infer<typeof Dto.mappingReportResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const { isClosed, restriction } = await mappingAccess({
                tx,
                conversationSlugId,
                audience,
            });
            if (restriction) return { kind: "restricted", reason: restriction };

            const { checkpoints, checkpointViewSnapshotId } =
                await readMappingTimeline({
                    db: tx,
                    conversationSlugId,
                    checkpointSlugId,
                });

            const scope = {
                db: tx,
                conversationSlugId,
                displayLanguage,
                personalizationUserId: audience.userId,
            };
            const manifest = await readAnalysisFrameManifest({
                ...scope,
                analysisView,
                checkpointViewSnapshotId,
            });
            const view = manifest.analysisViewResolution;
            const report = {
                kind: "report",
                isClosed,
                checkpoints,
                surveyFrame: manifest.conversationViewSnapshot
                    ? surveyFrame({
                          conversationSlugId,
                          viewSnapshotId:
                              manifest.conversationViewSnapshot
                                  .conversationViewSnapshotId,
                          candidateId: manifest.frameKey?.candidateId,
                      })
                    : undefined,
                counters: manifest.counters,
                analysisView: {
                    requestedView: view.requestedView,
                    canonicalView: view.canonicalView,
                    resolvedGroupCount: view.resolvedGroupCount,
                    options: view.options.map(({ view, status }) => ({
                        view,
                        status,
                    })),
                },
                servedInputMode:
                    manifest.closedAnalysisSelection?.servedInputMode,
            } satisfies z.infer<typeof Dto.mappingReportResponse>;
            const frameKey = manifest.frameKey;
            if (frameKey === undefined) return report;

            const { content, descriptions } = await readMappingFrame({
                ...scope,
                frameKey,
                resolveDisplayContentPreferences,
            });
            return {
                ...report,
                frame: {
                    descriptionCursor: mappingDescriptionCursor({
                        conversationSlugId,
                        frameKey,
                        createdAt: descriptions.viewCreatedAt,
                    }),
                    groups: content.groups.clusters,
                    labels: descriptions.groupLabels.labels,
                    agreements: content.agreements.items,
                    disagreements: content.disagreements.items,
                    divisive: content.divisive.items,
                },
            };
        },
        { isolationLevel: "repeatable read" },
    );
}
