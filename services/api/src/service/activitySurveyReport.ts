import { httpErrors } from "@fastify/sensible";
import { and, arrayContains, eq, inArray, isNull, ne, sql } from "drizzle-orm";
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
    userTable,
} from "@/shared-backend/schema.js";
import { getEligibleParticipantIdsForAnalysis } from "@/shared-backend/surveyAnalysis.js";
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
import { surveyQuestionReadings } from "./surveyQuestionTranslation.js";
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
import { readMappingSurveyResults } from "./survey.js";
import { getActiveSurveyConfigRecord } from "./surveyParticipation.js";
import {
    buildProjectSurveyAggregateRows,
    buildPublicSurveyAggregateBlockRows,
    buildSurveyAggregateResultRows,
    loadSurveyResultsContext,
    shouldSuppressPublicSurveyAggregateBlock,
} from "./surveyResults.js";

const answerId = z.union([z.uuid(), z.string().regex(/^[A-Za-z0-9_-]{1,8}$/)]);
const capturedSurvey = z.strictObject({
    version: z.literal(1),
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

// Captures retain prompt and option wording, but activity translation work is
// for the current question. Never apply a later edit to a historical result.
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
    const unchanged = { rows, questionDisplayContents };
    const questions = new Map<string, SurveyAggregateRow[]>();
    for (const row of rows) {
        if (row.surveyScope === "project") continue;
        const group = questions.get(row.questionId);
        if (group) group.push(row);
        else questions.set(row.questionId, [row]);
    }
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
    const sources = current.filter((source) => {
        const recorded = questions.get(source.questionSlugId);
        if (!recorded) return false;
        const options = new Map(
            source.options.map((o) => [o.optionSlugId, o.optionText]),
        );
        return (
            options.size ===
                new Set(recorded.map((row) => row.optionId)).size &&
            recorded.every(
                (row) =>
                    row.question === source.questionText &&
                    options.get(row.optionId) === row.option,
            )
        );
    });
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
            return wording && option !== undefined
                ? { ...row, question: wording.question, option }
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
    const currentlyProtected = new Set<string>();
    if (publicAudience && report.questions.length > 0) {
        const [definitions, activity] = await Promise.all([
            loadSurveyDefinitions({ db, conversationId }),
            getActiveSurveyConfigRecord({ db, conversationId }),
        ]);
        for (const question of definitions.project?.definition?.questions ??
            []) {
            if (question.isPublicAggregateSuppressionEnabled)
                currentlyProtected.add(question.id);
        }
        for (const question of activity?.questions ?? []) {
            if (question.isPublicAggregateSuppressionEnabled)
                currentlyProtected.add(question.slugId);
        }
    }
    const rows = report.questions.flatMap((question) => {
        const protectedQuestion =
            question.protected || currentlyProtected.has(question.questionId);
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
    const wording = rows.some((row) => row.surveyScope === "project")
        ? await readCapturedProjectSurveyWording({
              db,
              conversationId,
              conversationSlugId,
              displayLanguage,
              reference: { qvInputSnapshotId: snapshot.snapshotId },
              rows,
          })
        : undefined;
    return {
        kind: "report",
        basis: "captured",
        hasSurvey: report.questions.length > 0,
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
                eq(gatheringResponseTable.isSeed, false),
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

async function comparisonParticipants(scope: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    const candidates = await comparisonContributors(scope);
    return (
        (await getEligibleParticipantIdsForAnalysis({
            ...scope,
            candidateParticipantIds: [...candidates],
        })) ?? candidates
    );
}

export async function readActivitySurveyReport({
    db,
    conversationSlugId,
    mapping,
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
            if (
                activity.type !== "gathering" &&
                activity.prioritizationType !== "comparisons"
            )
                throw httpErrors.notFound("Activity survey report unavailable");

            const scope = { db: tx, conversationId: activity.id };
            const definitions = await loadSurveyDefinitions(scope);
            const hasActivitySurvey = definitions.activity?.deletedAt === null;
            const projectSurvey = definitions.project?.definition;
            const report = {
                kind: "report",
                basis: "current",
                suppressionThreshold: PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
            } as const;
            if (!hasActivitySurvey && !projectSurvey)
                return { ...report, hasSurvey: false, rows: [] };
            const participantIds = await (activity.type === "gathering"
                ? gatheringParticipants(scope)
                : comparisonParticipants(scope));
            const activityContext = await loadSurveyResultsContext({
                ...scope,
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
                              questions: projectSurvey.questions,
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
                          sourceVersion: project.sourceVersion,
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
