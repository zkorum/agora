import { httpErrors } from "@fastify/sensible";
import { geographicReportRows } from "./survey/geography.js";
import {
    and,
    arrayContains,
    eq,
    inArray,
    isNotNull,
    isNull,
    ne,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    comparisonAnswerTable,
    comparisonResponseTable,
    conversationTable,
    gatheringConfigTable,
    gatheringResponseTable,
    rankingItemTable,
    surveyQuestionTable,
    userTable,
} from "@/shared-backend/schema.js";
import { readComparisonCheckpoints } from "./comparison.js";
import { comparisonSurveyFrame } from "./comparisonCloseSelection.js";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "@/shared/shared.js";
import type { Dto } from "@/shared/types/dto.js";
import type {
    SurveyAggregateRow,
    SurveyQuestionResultDisplayContent,
} from "@/shared/types/zod.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { fetchCurrentSurveyQuestionSources } from "./contentTranslation.js";
import { createContentTranslationAvailabilityService } from "./contentTranslationAvailability.js";
import {
    capturedActivityQuestions,
    matchesCapturedQuestion,
    surveyQuestionReadings,
} from "./surveyQuestionTranslation.js";
import { gatheringResponseEligibility } from "./gatheringEligibility.js";
import { readMappingTimeline, surveyFrame } from "./mappingTimeline.js";
import type { PolisResultTarget } from "./opinionGroupAnalysis.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { loadSurveyDefinitions } from "./participantProjectSurvey.js";
import {
    projectSurveyWording,
    readCapturedProjectSurveyWording,
    readProjectSurveyTranslations,
} from "./projectSurveyTranslation.js";
import { servedQvCaptureQuery } from "./qvQueries.js";
import {
    readComparisonSurveyResults,
    readMappingSurveyResults,
} from "./survey.js";
import {
    buildProjectSurveyAggregateRows,
    buildPublicSurveyAggregateBlockRows,
    buildSurveyAggregateResultRows,
    loadSurveyResultsContext,
    shouldSuppressPublicSurveyAggregateBlock,
} from "./surveyResults.js";

const answerId = z.union([z.uuid(), z.string().regex(/^[A-Za-z0-9_-]{1,8}$/)]);
const projectRevision = z.strictObject({
    id: z.int().positive(),
    revision: z.int().positive(),
});
const capturedSurvey = z.strictObject({
    version: z.literal(1),
    project: z
        .union([
            projectRevision.extend({
                questionContentIds: z.array(z.int().positive()).nonempty(),
                optionContentIds: z.array(z.int().positive()),
            }),
            projectRevision,
        ])
        .optional(),
    questions: z.array(
        z.strictObject({
            questionId: answerId,
            question: z.string(),
            scope: z.enum(["project", "activity"]),
            protected: z.boolean(),
            respondents: z.int().nonnegative(),
            options: z.array(
                z.strictObject({
                    optionId: answerId,
                    option: z.string(),
                    count: z.int().nonnegative(),
                }),
            ),
        }),
    ),
});

async function localizeActivityRows({
    db,
    conversationSlugId,
    conversationId,
    displayLanguage,
    userId,
    rows,
    questionDisplayContents = [],
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    conversationId: number;
    displayLanguage: SupportedDisplayLanguageCodes;
    userId?: string;
    rows: SurveyAggregateRow[];
    questionDisplayContents?: SurveyQuestionResultDisplayContent[];
}) {
    rows = await geographicReportRows({
        db,
        conversationId,
        rows,
        displayLanguage,
    });
    rows = rows.filter((row) => !("geographicPath" in row) || row.count !== 0);
    const hidden = new Set(
        rows
            .filter((row) => "geographicPath" in row && row.isSuppressed)
            .map((row) => row.questionId),
    );
    if (hidden.size) {
        rows = rows.filter((row) => !hidden.has(row.questionId));
        questionDisplayContents = questionDisplayContents.filter(
            (content) => !hidden.has(content.questionSlugId),
        );
    }
    const unchanged = { rows, questionDisplayContents };
    const questions = capturedActivityQuestions(rows);
    if (!questions.size) return unchanged;
    const preferences = await createContentTranslationAvailabilityService(
        db,
    ).getDisplayContentPreferencesForConversation({
        conversationSlugId,
        personalizationUserId: userId,
        headerDisplayLanguage: displayLanguage,
        displayLanguageSource: "request",
    });
    if (!preferences.translationAllowed) return unchanged;
    const current = await fetchCurrentSurveyQuestionSources({
        db,
        conversationSlugId,
        conversationId,
    });
    const sources = current.filter((source) =>
        matchesCapturedQuestion({
            source,
            question: questions.get(source.questionSlugId),
        }),
    );
    const readings = await surveyQuestionReadings({ db, sources, preferences });
    const translated = new Map<
        string,
        { question: string; options: Map<string, string> }
    >();
    for (const { questionSlugId, displayContent } of readings) {
        if (
            displayContent.status !== "available" ||
            displayContent.mode !== "translated"
        )
            continue;
        const { questionText, options } = displayContent.content;
        translated.set(questionSlugId, {
            question: questionText,
            options: new Map(
                options.map((o) => [o.optionSlugId, o.optionText]),
            ),
        });
    }
    return {
        rows: rows.map((row) => {
            const wording = translated.get(row.questionId);
            const option = wording?.options.get(row.optionId);
            return wording && (option !== undefined || "geographicPath" in row)
                ? {
                      ...row,
                      question: wording.question,
                      option: option ?? row.option,
                  }
                : row;
        }),
        questionDisplayContents: [...questionDisplayContents, ...readings],
    };
}

async function readCapturedQvSurvey({
    db,
    conversationId,
    conversationSlugId,
    displayLanguage,
    publicAudience,
    userId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    conversationSlugId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
    publicAudience: boolean;
    userId?: string;
}): Promise<z.infer<typeof Dto.activitySurveyReportResponse>> {
    const snapshot = (await servedQvCaptureQuery({ db, conversationId })).at(0);
    if (snapshot === undefined)
        return { kind: "unavailable", reason: "no_tally" };
    if (snapshot.surveyReport === null)
        return { kind: "unavailable", reason: "no_capture" };
    const report = capturedSurvey.parse(snapshot.surveyReport);
    const questions = report.questions.filter(
        (q) => q.scope === "activity" || snapshot.projectMatches,
    );
    const current = surveyQuestionTable;
    const restrictions =
        publicAudience && questions.some((q) => !q.protected)
            ? await db
                  .select({
                      slug: current.slugId,
                      projectQuestionId: current.projectQuestionId,
                      protected: current.isPublicAggregateSuppressionEnabled,
                  })
                  .from(current)
                  .where(
                      or(
                          and(
                              eq(current.conversationId, conversationId),
                              inArray(
                                  current.slugId,
                                  questions
                                      .filter((q) => q.scope === "activity")
                                      .map((q) => q.questionId),
                              ),
                          ),
                          and(
                              eq(current.projectId, snapshot.projectId),
                              isNotNull(current.currentContentId),
                          ),
                      ),
                  )
            : [];
    const protections = new Map(
        restrictions.map((q) => [q.projectQuestionId ?? q.slug, q.protected]),
    );
    const rows = questions.flatMap((question) => {
        const protectedQuestion =
            question.protected ||
            (protections.get(question.questionId) ??
                question.scope === "project");
        return buildPublicSurveyAggregateBlockRows({
            question: {
                slugId: question.questionId,
                questionText: question.question,
                questionType: "choice",
                isPublicAggregateSuppressionEnabled: protectedQuestion,
            },
            surveyScope: question.scope,
            optionCounts: question.options,
            denominator: question.respondents,
            isSuppressed:
                publicAudience &&
                shouldSuppressPublicSurveyAggregateBlock({
                    optionCounts: question.options,
                    isPublicAggregateSuppressionEnabled: protectedQuestion,
                }),
        });
    });
    const wording =
        report.project &&
        "questionContentIds" in report.project &&
        rows.some((row) => row.surveyScope === "project")
            ? await readCapturedProjectSurveyWording({
                  db,
                  conversationId,
                  conversationSlugId,
                  displayLanguage,
                  reference: report.project,
                  rows,
              })
            : undefined;
    return {
        kind: "report",
        basis: "captured",
        hasSurvey: questions.length > 0,
        suppressionThreshold: PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
        ...(await localizeActivityRows({
            db,
            conversationId,
            conversationSlugId,
            displayLanguage,
            userId,
            rows: wording ? rows.map(wording.localize) : rows,
            questionDisplayContents: wording?.readings,
        })),
    };
}

export async function gatheringParticipants({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    const responses = await db
        .selectDistinct({ userId: gatheringResponseTable.authorId })
        .from(gatheringResponseTable)
        .where(
            and(
                eq(gatheringResponseTable.conversationId, conversationId),
                isNull(gatheringResponseTable.moderation),
                gatheringResponseEligibility(db),
            ),
        );
    return new Set(
        responses.flatMap(({ userId }) => (userId === null ? [] : [userId])),
    );
}

export async function comparisonContributors({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    const availableItems = db
        .select({ slugId: rankingItemTable.slugId })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                currentRankingItemSourceCondition(),
                inArray(rankingItemTable.lifecycleStatus, [
                    "active",
                    "in_progress",
                ]),
            ),
        );
    const responses = await db
        .selectDistinct({ userId: userTable.id })
        .from(comparisonResponseTable)
        .innerJoin(
            userTable,
            eq(userTable.id, comparisonResponseTable.participantId),
        )
        .innerJoin(
            comparisonAnswerTable,
            eq(
                comparisonAnswerTable.comparisonResponseId,
                comparisonResponseTable.id,
            ),
        )
        .where(
            and(
                eq(comparisonResponseTable.conversationId, conversationId),
                eq(userTable.isDeleted, false),
                isNull(comparisonResponseTable.detachedAt),
                isNull(comparisonAnswerTable.deletedAt),
                // Both choices must survive the scoring worker's candidate-set projection.
                ne(
                    comparisonAnswerTable.bestSlugId,
                    comparisonAnswerTable.worstSlugId,
                ),
                inArray(comparisonAnswerTable.bestSlugId, availableItems),
                inArray(comparisonAnswerTable.worstSlugId, availableItems),
                arrayContains(
                    comparisonAnswerTable.candidateSet,
                    sql`array[${comparisonAnswerTable.bestSlugId}, ${comparisonAnswerTable.worstSlugId}]::text[]`,
                ),
            ),
        );
    return new Set(responses.map(({ userId }) => userId));
}

export async function readActivitySurveyReport({
    db,
    conversationSlugId,
    mapping,
    comparison,
    displayLanguage,
    audience,
}: z.infer<typeof Dto.activitySurveyReportRequest> & {
    db: PostgresJsDatabase;
    displayLanguage: SupportedDisplayLanguageCodes;
    audience:
        | { kind: "participant"; userId?: string }
        | { kind: "management"; userId: string };
}): Promise<z.infer<typeof Dto.activitySurveyReportResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const activity = (
                await tx
                    .select({
                        id: conversationTable.id,
                        type: conversationTable.conversationType,
                        prioritizationType:
                            conversationTable.prioritizationType,
                        visibility:
                            conversationTable.communityResultsVisibility,
                        legacyGatheringVisibility:
                            gatheringConfigTable.responseVisibility,
                        isClosed: conversationTable.isClosed,
                    })
                    .from(conversationTable)
                    .leftJoin(
                        gatheringConfigTable,
                        eq(
                            gatheringConfigTable.id,
                            conversationTable.gatheringConfigId,
                        ),
                    )
                    .where(
                        and(
                            eq(conversationTable.slugId, conversationSlugId),
                            readableAnalysisConversationCondition(tx),
                        ),
                    )
            ).at(0);
            if (activity === undefined) throw httpErrors.notFound();
            const publicAudience = audience.kind === "participant";
            if (publicAudience) {
                const reason = getCommunityResultsRestriction({
                    isClosed: activity.isClosed,
                    visibility:
                        activity.visibility ??
                        (activity.legacyGatheringVisibility === "facilitators"
                            ? "facilitators_only"
                            : null),
                });
                if (reason !== undefined) return { kind: "restricted", reason };
            } else {
                await requireConversationCapabilityBySlug({
                    db: tx,
                    userId: audience.userId,
                    conversationSlugId,
                    capability: "conversation_view_restricted_survey",
                });
            }

            if (mapping && activity.type !== "polis")
                throw httpErrors.badRequest("Expected a Mapping activity");
            if (comparison && activity.prioritizationType !== "comparisons")
                throw httpErrors.badRequest("Expected a comparison activity");
            const reader = {
                db: tx,
                conversationId: activity.id,
                conversationSlugId,
                displayLanguage,
                userId: audience.userId,
            };
            if (activity.prioritizationType === "qv")
                return await readCapturedQvSurvey({
                    ...reader,
                    publicAudience,
                });
            if (activity.type === "polis") {
                const target: PolisResultTarget =
                    mapping?.checkpointSlugId === undefined
                        ? { kind: "current", isClosed: activity.isClosed }
                        : (
                              await readMappingTimeline({
                                  db: tx,
                                  conversationSlugId,
                                  isClosed: activity.isClosed,
                                  checkpointSlugId: mapping.checkpointSlugId,
                              })
                          ).target;
                const report = await readMappingSurveyResults({
                    ...reader,
                    target,
                    analysisView: mapping?.analysisView,
                    accessLevel: publicAudience ? "public" : "owner",
                });
                return {
                    kind: "report",
                    hasSurvey: report.hasSurvey,
                    surveyFrame:
                        report.source?.kind === "polis_frame"
                            ? surveyFrame({
                                  conversationSlugId,
                                  viewSnapshotId: report.source.viewSnapshotId,
                                  candidateId: report.source.candidateId,
                              })
                            : undefined,
                    basis:
                        report.source?.kind === "original_close"
                            ? "captured"
                            : "current",
                    ...(await localizeActivityRows({
                        ...reader,
                        rows: report.fullRows ?? report.suppressedRows,
                        questionDisplayContents: report.questionDisplayContents,
                    })),
                    suppressionThreshold: report.suppressionThreshold,
                };
            }
            if (activity.prioritizationType === "comparisons") {
                let rankingStatsSnapshotId: number | undefined;
                if (comparison?.checkpointSlugId !== undefined) {
                    const checkpoints = await readComparisonCheckpoints({
                        db: tx,
                        conversationId: activity.id,
                    });
                    rankingStatsSnapshotId = checkpoints.find(
                        (checkpoint) =>
                            comparisonSurveyFrame({
                                conversationSlugId,
                                snapshotId: checkpoint.rankingStatsSnapshotId,
                            }) === comparison.checkpointSlugId,
                    )?.rankingStatsSnapshotId;
                    if (rankingStatsSnapshotId === undefined)
                        throw httpErrors.notFound(
                            "Ranking checkpoint not found",
                        );
                }
                const capture = await readComparisonSurveyResults({
                    ...reader,
                    rankingStatsSnapshotId,
                    accessLevel: publicAudience ? "public" : "owner",
                });
                if (!capture)
                    return { kind: "unavailable", reason: "no_capture" };
                const { results, snapshotId } = capture;
                return {
                    kind: "report",
                    basis: "captured",
                    hasSurvey: results.hasSurvey,
                    surveyFrame: comparisonSurveyFrame({
                        conversationSlugId,
                        snapshotId,
                    }),
                    suppressionThreshold: results.suppressionThreshold,
                    ...(await localizeActivityRows({
                        ...reader,
                        rows: results.fullRows ?? results.suppressedRows,
                        questionDisplayContents:
                            results.questionDisplayContents,
                    })),
                };
            }
            if (activity.type !== "gathering")
                throw httpErrors.notFound("Activity survey report unavailable");

            const scope = { db: tx, conversationId: activity.id };
            const definitions = await loadSurveyDefinitions(scope);
            const hasActivitySurvey = definitions.activity?.deletedAt === null;
            const projectSurvey = definitions.project?.config;
            const report = {
                kind: "report",
                basis: "current",
                suppressionThreshold: PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
            } as const;
            if (!hasActivitySurvey && !projectSurvey)
                return { ...report, hasSurvey: false, rows: [] };
            const participantIds = await gatheringParticipants(scope);
            const activityContext = await loadSurveyResultsContext({
                ...scope,
                latestActivity: definitions.activity,
                participantIds,
            });
            const activityRows = buildSurveyAggregateResultRows({
                context: activityContext,
                includeFullRows: !publicAudience,
                includePartialResponses: true,
            });
            const project = definitions.project;
            const [projectRows, translations] =
                project && projectSurvey
                    ? await Promise.all([
                          buildProjectSurveyAggregateRows({
                              db: tx,
                              survey: projectSurvey,
                              projectId: project.projectId,
                              participantIds,
                              publicAudience,
                          }),
                          readProjectSurveyTranslations({
                              db: tx,
                              projectId: project.projectId,
                              revision: project.revision,
                              questions: projectSurvey.questions.map((q) => ({
                                  id: q.slugId,
                                  options: q.options.map((o) => ({
                                      id: o.slugId,
                                  })),
                              })),
                              scope: {
                                  kind: "activity",
                                  conversationSlugId,
                                  displayLanguage,
                              },
                          }),
                      ])
                    : [[], undefined];
            const wording =
                project && translations
                    ? projectSurveyWording({
                          bundles: translations,
                          rows: projectRows,
                      })
                    : undefined;
            return {
                ...report,
                hasSurvey: true,
                ...(await localizeActivityRows({
                    ...reader,
                    questionDisplayContents: wording?.readings,
                    rows: [
                        ...(wording
                            ? projectRows.map(wording.localize)
                            : projectRows),
                        ...(publicAudience
                            ? activityRows.suppressedRows
                            : activityRows.fullRows
                        ).map((row) => ({
                            ...row,
                            surveyScope: "activity" as const,
                        })),
                    ],
                })),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
