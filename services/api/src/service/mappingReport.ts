import { httpErrors } from "@fastify/sensible";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    opinionGroupCandidateDescriptionLocaleRequestTable as localeRequests,
} from "@/shared-backend/schema.js";
import type { Dto, zodMappingReportOption } from "@/shared/types/dto.js";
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
import {
    type AnalysisViewOption,
    normalizedClarity,
} from "./opinionGroupAnalysis.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { retrySerializationFailure } from "./retrySerializationFailure.js";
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

function mappingReportOptions(
    options: readonly AnalysisViewOption[],
): z.infer<typeof zodMappingReportOption>[] {
    return options.map((option) => {
        const { view, status } = option;
        // The preferred count can be unavailable while the mode still uses Auto.
        if (view === "facilitator_preference" && status === "unavailable") {
            const hasFallback = options.some(
                (item) => item.view === "auto" && item.status !== "unavailable",
            );
            return {
                view,
                status: hasFallback ? "available" : "unavailable",
                groupCount: null,
            };
        }
        if (view === "facilitator_preference" || view === "auto") {
            return {
                view,
                status,
                groupCount:
                    status === "unavailable" || option.resolvesToView === "auto"
                        ? null
                        : option.candidate.groupCount,
            };
        }
        if (status === "unavailable") return { view, status };
        const { selectionScore, silhouetteScore, balanceScore } =
            option.candidate.assessment;
        const clarity = normalizedClarity(silhouetteScore);
        return {
            view,
            status,
            scores: {
                overall: Math.round(selectionScore * 100),
                clarity: clarity === null ? null : Math.round(clarity * 100),
                balance:
                    balanceScore === null
                        ? null
                        : Math.round(balanceScore * 100),
            },
        };
    });
}

export async function requestMappingGroupDescriptions({
    db,
    audience,
    displayLanguage,
    request,
}: MappingReader & {
    request: z.infer<typeof Dto.mappingDescriptionsRequest>;
}): Promise<z.infer<typeof Dto.mappingDescriptionsResponse>> {
    const {
        conversationSlugId,
        checkpointSlugId,
        analysisView,
        descriptionCursor,
    } = request;
    return await retrySerializationFailure(() =>
        getPrimaryDatabase(db).transaction(
            async (tx) => {
                const { restriction, isClosed } = await mappingAccess({
                    tx,
                    conversationSlugId,
                    audience,
                });
                if (restriction) throw httpErrors.forbidden();
                const { target } = await readMappingTimeline({
                    db: tx,
                    conversationSlugId,
                    checkpointSlugId,
                    isClosed,
                });
                const { manifest } = await readAnalysisFrameManifest({
                    db: tx,
                    conversationSlugId,
                    displayLanguage,
                    target,
                    analysisView,
                });
                const frameKey = manifest.frameKey;
                if (!frameKey || !manifest.aiLabelsExpected)
                    throw httpErrors.conflict();
                const descriptions = await readAnalysisFrameDescriptions({
                    db: tx,
                    conversationSlugId,
                    frameKey,
                    displayLanguage,
                });
                if (
                    descriptionCursor !==
                    mappingDescriptionCursor({
                        conversationSlugId,
                        frameKey,
                        createdAt: descriptions.viewCreatedAt,
                    })
                )
                    throw httpErrors.conflict();
                if (!descriptions.needsDescriptionRequest)
                    return { status: "available" };
                await tx
                    .insert(localeRequests)
                    .values({
                        candidateId: frameKey.candidateId,
                        locale: descriptions.locale,
                    })
                    .onConflictDoNothing();
                return { status: "requested" };
            },
            { isolationLevel: "repeatable read" },
        ),
    );
}

async function descriptionAction({
    tx,
    descriptions,
    options,
}: {
    tx: PostgresTransaction;
    descriptions: Awaited<ReturnType<typeof readAnalysisFrameDescriptions>>;
    options: readonly AnalysisViewOption[];
}): Promise<"automatic" | "generate" | "pending" | undefined> {
    if (!descriptions.needsDescriptionRequest) return undefined;
    const { frameKey, groupDescriptionDisplay } = descriptions.groupLabels;
    const pending = await tx
        .select({ id: localeRequests.id })
        .from(localeRequests)
        .where(
            and(
                eq(localeRequests.candidateId, frameKey.candidateId),
                eq(localeRequests.locale, descriptions.locale),
            ),
        );
    if (pending.length) return "pending";
    const preferred = options.find(
        (option) => option.view === "facilitator_preference",
    );
    const main =
        preferred?.status === "unavailable"
            ? options.find((option) => option.view === "auto")
            : preferred;
    const isMain =
        main &&
        main.status !== "unavailable" &&
        main.candidate.candidateId === frameKey.candidateId;
    return isMain || groupDescriptionDisplay.displayedLocale !== null
        ? "automatic"
        : "generate";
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

            const { checkpoints, target } = await readMappingTimeline({
                db: tx,
                conversationSlugId,
                isClosed,
                checkpointSlugId,
            });

            const scope = {
                db: tx,
                conversationSlugId,
                displayLanguage,
                personalizationUserId: audience.userId,
            };
            const { manifest, surveySource, frameMode } =
                await readAnalysisFrameManifest({
                    ...scope,
                    analysisView,
                    target,
                });
            const view = manifest.analysisViewResolution;
            const snapshot = manifest.conversationViewSnapshot;
            const live = !isClosed && target.kind === "current";
            const hasSurvey =
                configuredSurvey ||
                (await hasRetainedMappingSurvey({ db: tx, surveySource }));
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
                    options: mappingReportOptions(view.options),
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
                                  frameMode,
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
                    descriptionAction: await descriptionAction({
                        tx,
                        descriptions,
                        options: view.options,
                    }),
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
