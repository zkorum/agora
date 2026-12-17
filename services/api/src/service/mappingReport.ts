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
    hasUnansweredOpinions,
    readMappingFrame,
    readUnrankedMappingOpinions,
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
import { hasConfiguredSurvey } from "./participantProjectSurvey.js";
import { hasRetainedMappingSurvey } from "./survey.js";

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
            id: conversationTable.id,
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
        conversationId: conversation.id,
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
            const { conversationId, isClosed, restriction } =
                await mappingAccess({
                    tx,
                    conversationSlugId,
                    audience,
                });
            const configuredSurvey = await hasConfiguredSurvey({
                db: tx,
                conversationId,
            });
            // Personal answers are still accessible when community results are hidden.
            if (restriction)
                return {
                    kind: "restricted",
                    reason: restriction,
                    hasSurvey: configuredSurvey || undefined,
                };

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
            const { manifest, surveySource } = await readAnalysisFrameManifest({
                ...scope,
                analysisView,
                checkpointViewSnapshotId,
            });
            const view = manifest.analysisViewResolution;
            const snapshot = manifest.conversationViewSnapshot;
            const live = !isClosed && checkpointViewSnapshotId === undefined;
            const hasSurvey =
                configuredSurvey ||
                ((checkpointViewSnapshotId !== undefined ||
                    manifest.closedAnalysisSelection?.servedInputMode ===
                        "closing") &&
                    snapshot !== undefined &&
                    surveySource !== undefined &&
                    (await hasRetainedMappingSurvey({
                        db: tx,
                        viewSnapshotId: snapshot.conversationViewSnapshotId,
                        surveySource,
                    })));
            const report = {
                kind: "report",
                isClosed,
                hasSurvey,
                hasUnansweredOpinions:
                    live && audience.kind === "participant" && audience.userId
                        ? await hasUnansweredOpinions({
                              db: tx,
                              conversationSlugId,
                              personalizationUserId: audience.userId,
                          })
                        : undefined,
                checkpoints,
                surveyFrame: snapshot
                    ? surveyFrame({
                          conversationSlugId,
                          viewSnapshotId: snapshot.conversationViewSnapshotId,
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
            if (!frameKey || !snapshot) {
                if (!snapshot && !live) return report;
                return {
                    ...report,
                    opinions: await readUnrankedMappingOpinions({
                        db: tx,
                        viewerUserId: audience.userId,
                        displayContentPreferences:
                            await resolveDisplayContentPreferences({ db: tx }),
                        source: snapshot
                            ? {
                                  snapshotId: snapshot.analysisSnapshotId,
                                  frameMode:
                                      checkpointViewSnapshotId === undefined
                                          ? "live"
                                          : "checkpoint",
                              }
                            : { conversationId },
                    }),
                };
            }

            const { groups, outcomes, descriptions, opinions } =
                await readMappingFrame({
                    ...scope,
                    frameKey,
                    resolveDisplayContentPreferences,
                });
            return {
                ...report,
                opinions,
                frame: {
                    descriptionCursor: mappingDescriptionCursor({
                        conversationSlugId,
                        frameKey,
                        createdAt: descriptions.viewCreatedAt,
                    }),
                    groups,
                    labels: descriptions.groupLabels.labels,
                    outcomes,
                },
            };
        },
        { isolationLevel: "repeatable read" },
    );
}
