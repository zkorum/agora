import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import {
    comparisonAnswerTable,
    comparisonResponseTable,
    opinionModerationTable,
    opinionTable,
    surveyAnswerTable,
    surveyResponseTable,
    userTable,
    voteTable,
} from "@/shared-backend/schema.js";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "@/shared/shared.js";
import {
    groupSurveyAnswerOptionRows,
    loadSurveyAnswerOptionRows,
} from "@/service/surveyAnswerOptions.js";
import type {
    ConversationType,
    SurveyCompletionCounts,
    SurveyAggregateRow as PublicSurveyAggregateRow,
} from "@/shared/types/zod.js";
import {
    deriveSurveyGate,
    deriveSurveyQuestionFormItem,
    getActiveSurveyConfigRecord,
    type ActiveSurveyConfigRecord,
    type StoredSurveyAnswer,
    type SurveyParticipantState,
} from "@/service/survey.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export interface SurveyParticipantResultState {
    participantId: string;
    surveyState: SurveyParticipantState;
    surveyGate: ReturnType<typeof deriveSurveyGate>;
}

export interface SurveyResultsContext {
    activeSurveyConfig: ActiveSurveyConfigRecord | undefined;
    participantIds: Set<string>;
    participantStates: SurveyParticipantResultState[];
}

function formatPercentage({
    numerator,
    denominator,
}: {
    numerator: number;
    denominator: number;
}): number | undefined {
    if (denominator === 0) {
        return undefined;
    }

    return Number(((numerator / denominator) * 100).toFixed(2));
}

export function buildSurveyCompletionCounts({
    context,
}: {
    context: SurveyResultsContext;
}): SurveyCompletionCounts {
    const participantStates = getCountedParticipantStates({ context });
    const participantIdsWithState = new Set(
        participantStates.map(
            (participantState) => participantState.participantId,
        ),
    );
    let completeValid = 0;
    let needsUpdate = 0;
    let notStarted = 0;
    let inProgress = 0;

    for (const participantState of participantStates) {
        switch (participantState.surveyGate.status) {
            case "complete_valid":
                completeValid += 1;
                break;
            case "needs_update":
                needsUpdate += 1;
                break;
            case "not_started":
                notStarted += 1;
                break;
            case "in_progress":
                inProgress += 1;
                break;
            case "withdrawn":
                notStarted += 1;
                break;
            case "no_survey":
                break;
        }
    }

    return {
        total: context.participantIds.size,
        completeValid,
        needsUpdate,
        notStarted:
            notStarted +
            context.participantIds.size -
            participantIdsWithState.size,
        inProgress,
    };
}

async function loadSurveyCountedParticipantIds({
    db,
    conversationId,
    conversationType,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    conversationType: ConversationType;
}): Promise<Set<string>> {
    const participantRows =
        conversationType === "prioritizing"
            ? await db
                  .selectDistinct({
                      participantId: userTable.id,
                  })
                  .from(comparisonResponseTable)
                  .innerJoin(
                      comparisonAnswerTable,
                      eq(
                          comparisonAnswerTable.comparisonResponseId,
                          comparisonResponseTable.id,
                      ),
                  )
                  .innerJoin(
                      userTable,
                      eq(comparisonResponseTable.participantId, userTable.id),
                  )
                  .where(
                      and(
                          eq(
                              comparisonResponseTable.conversationId,
                              conversationId,
                          ),
                          eq(userTable.isDeleted, false),
                          isNull(comparisonAnswerTable.deletedAt),
                      ),
                  )
            : await db
                  .selectDistinct({ participantId: voteTable.authorId })
                  .from(voteTable)
                  .innerJoin(
                      opinionTable,
                      eq(voteTable.opinionId, opinionTable.id),
                  )
                  .innerJoin(userTable, eq(voteTable.authorId, userTable.id))
                  .leftJoin(
                      opinionModerationTable,
                      and(
                          eq(opinionModerationTable.opinionId, opinionTable.id),
                          isNull(opinionModerationTable.deletedAt),
                      ),
                  )
                  .where(
                      and(
                          eq(opinionTable.conversationId, conversationId),
                          eq(userTable.isDeleted, false),
                          isNull(opinionModerationTable.id),
                          isNotNull(opinionTable.currentContentId),
                          isNotNull(voteTable.currentContentId),
                      ),
                  );

    return new Set(participantRows.map((row) => row.participantId));
}

function getCountedParticipantStates({
    context,
}: {
    context: SurveyResultsContext;
}): SurveyParticipantResultState[] {
    return context.participantStates.filter((participantState) =>
        context.participantIds.has(participantState.participantId),
    );
}

const SURVEY_QUERY_ID_BATCH_SIZE = 10_000;

async function loadRowsInIdBatches<Id extends string | number, Row>({
    ids,
    loadBatch,
}: {
    ids: Id[];
    loadBatch: (ids: Id[]) => Promise<Row[]>;
}): Promise<Row[]> {
    const rows: Row[] = [];
    for (
        let offset = 0;
        offset < ids.length;
        offset += SURVEY_QUERY_ID_BATCH_SIZE
    ) {
        rows.push(
            ...(await loadBatch(
                ids.slice(offset, offset + SURVEY_QUERY_ID_BATCH_SIZE),
            )),
        );
    }
    return rows;
}

export async function loadSurveyResultsContext({
    db,
    conversationId,
    conversationType = "polis",
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    conversationType?: ConversationType;
}): Promise<SurveyResultsContext> {
    const activeSurveyConfig = await getActiveSurveyConfigRecord({
        db,
        conversationId,
    });

    if (activeSurveyConfig === undefined) {
        return {
            activeSurveyConfig: undefined,
            participantIds: new Set(),
            participantStates: [],
        };
    }

    const countedParticipantIds = await loadSurveyCountedParticipantIds({
        db,
        conversationId,
        conversationType,
    });
    if (countedParticipantIds.size === 0) {
        return {
            activeSurveyConfig,
            participantIds: countedParticipantIds,
            participantStates: [],
        };
    }

    const responseRows = await loadRowsInIdBatches({
        ids: Array.from(countedParticipantIds),
        loadBatch: async (participantIds) =>
            await db
                .select({
                    responseId: surveyResponseTable.id,
                    participantId: surveyResponseTable.participantId,
                    createdAt: surveyResponseTable.createdAt,
                    updatedAt: surveyResponseTable.updatedAt,
                    completedAt: surveyResponseTable.completedAt,
                    withdrawnAt: surveyResponseTable.withdrawnAt,
                })
                .from(surveyResponseTable)
                .innerJoin(
                    userTable,
                    eq(surveyResponseTable.participantId, userTable.id),
                )
                .where(
                    and(
                        eq(surveyResponseTable.conversationId, conversationId),
                        eq(userTable.isDeleted, false),
                        inArray(
                            surveyResponseTable.participantId,
                            participantIds,
                        ),
                    ),
                ),
    });
    responseRows.sort(
        (left, right) =>
            left.createdAt.getTime() - right.createdAt.getTime() ||
            left.responseId - right.responseId,
    );

    const responseIds = responseRows.map((response) => response.responseId);
    const answerRows = await loadRowsInIdBatches({
        ids: responseIds,
        loadBatch: async (surveyResponseIds) =>
            await db
                .select({
                    surveyResponseId: surveyAnswerTable.surveyResponseId,
                    answerId: surveyAnswerTable.id,
                    surveyQuestionId: surveyAnswerTable.surveyQuestionId,
                    answeredQuestionSemanticVersion:
                        surveyAnswerTable.answeredQuestionSemanticVersion,
                    textValueHtml: surveyAnswerTable.textValueHtml,
                    textValuePlainText: surveyAnswerTable.textValuePlainText,
                })
                .from(surveyAnswerTable)
                .where(
                    and(
                        inArray(
                            surveyAnswerTable.surveyResponseId,
                            surveyResponseIds,
                        ),
                        isNull(surveyAnswerTable.deletedAt),
                    ),
                ),
    });

    const answerIds = answerRows.map((answer) => answer.answerId);
    const answerOptionRows = await loadRowsInIdBatches({
        ids: answerIds,
        loadBatch: async (surveyAnswerIds) =>
            await loadSurveyAnswerOptionRows({
                db,
                answerIds: surveyAnswerIds,
                includeText: false,
            }),
    });

    const optionsByAnswerId = groupSurveyAnswerOptionRows(answerOptionRows);

    const answersByResponseId = new Map<
        number,
        Map<number, StoredSurveyAnswer>
    >();
    for (const answer of answerRows) {
        const answersByQuestionId =
            answersByResponseId.get(answer.surveyResponseId) ??
            new Map<number, StoredSurveyAnswer>();
        answersByQuestionId.set(answer.surveyQuestionId, {
            answerId: answer.answerId,
            answeredQuestionSemanticVersion:
                answer.answeredQuestionSemanticVersion,
            textValueHtml: answer.textValueHtml,
            textValuePlainText: answer.textValuePlainText,
            optionSlugIds:
                optionsByAnswerId.get(answer.answerId)?.optionSlugIds ?? [],
            optionTextValues: optionsByAnswerId.get(answer.answerId)
                ?.optionTextValues,
        });
        answersByResponseId.set(answer.surveyResponseId, answersByQuestionId);
    }

    const participantStates = responseRows.map((response) => {
        const surveyState: SurveyParticipantState = {
            activeSurveyConfig,
            response: {
                id: response.responseId,
                createdAt: response.createdAt,
                updatedAt: response.updatedAt,
                completedAt: response.completedAt,
                withdrawnAt: response.withdrawnAt,
            },
            answersByQuestionId:
                answersByResponseId.get(response.responseId) ??
                new Map<number, StoredSurveyAnswer>(),
        };

        return {
            participantId: response.participantId,
            surveyState,
            surveyGate: deriveSurveyGate({
                surveyState,
                participantId: response.participantId,
            }),
        };
    });

    return {
        activeSurveyConfig,
        participantIds: countedParticipantIds,
        participantStates,
    };
}

interface SurveyAggregatePublicOptionCount {
    optionId: string;
    option: string;
    count: number;
}

function shouldSuppressPublicSurveyAggregateBlock({
    optionCounts,
    isPublicAggregateSuppressionEnabled,
}: {
    optionCounts: SurveyAggregatePublicOptionCount[];
    isPublicAggregateSuppressionEnabled: boolean;
}): boolean {
    return (
        isPublicAggregateSuppressionEnabled &&
        optionCounts.some(
            (optionCount) =>
                optionCount.count > 0 &&
                optionCount.count < PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
        )
    );
}

function buildPublicSurveyAggregateBlockRows({
    question,
    optionCounts,
    denominator,
    isSuppressed,
}: {
    question: ActiveSurveyConfigRecord["questions"][number];
    optionCounts: SurveyAggregatePublicOptionCount[];
    denominator: number;
    isSuppressed: boolean;
}): PublicSurveyAggregateRow[] {
    return optionCounts.map((optionCount) => ({
        scope: "overall",
        clusterId: "",
        clusterLabel: "",
        questionId: question.slugId,
        questionType: question.questionType,
        question: question.questionText,
        optionId: optionCount.optionId,
        option: optionCount.option,
        count: isSuppressed ? undefined : optionCount.count,
        percentage: isSuppressed
            ? undefined
            : formatPercentage({
                  numerator: optionCount.count,
                  denominator,
              }),
        isSuppressed,
        isPublicAggregateSuppressionEnabled:
            question.isPublicAggregateSuppressionEnabled,
        suppressionReason: isSuppressed ? "count_below_threshold" : undefined,
    }));
}

export function buildSurveyAggregateResultRows({
    context,
    includeFullRows,
}: {
    context: SurveyResultsContext;
    includeFullRows: boolean;
}): {
    suppressedRows: PublicSurveyAggregateRow[];
    fullRows: PublicSurveyAggregateRow[];
    hasPublicAggregateSuppressionEnabled: boolean;
} {
    const activeSurveyConfig = context.activeSurveyConfig;
    if (activeSurveyConfig === undefined) {
        return {
            suppressedRows: [],
            fullRows: [],
            hasPublicAggregateSuppressionEnabled: false,
        };
    }
    const questions = [...activeSurveyConfig.questions].sort(
        (a, b) =>
            a.displayOrder - b.displayOrder || a.slugId.localeCompare(b.slugId),
    );

    const participantStates = getCountedParticipantStates({ context });
    const countedParticipantStates = activeSurveyConfig.isOptional
        ? participantStates
        : participantStates.filter(
              (participantState) =>
                  participantState.surveyGate.status === "complete_valid",
          );
    const suppressedRows: PublicSurveyAggregateRow[] = [];
    const fullRows: PublicSurveyAggregateRow[] = [];
    let hasPublicAggregateSuppressionEnabled = false;

    for (const question of questions) {
        if (question.questionType === "free_text") {
            continue;
        }

        const optionCounts = new Map(
            question.options.map((option) => [option.slugId, 0]),
        );
        let respondents = 0;
        for (const participantState of countedParticipantStates) {
            const formItem = deriveSurveyQuestionFormItem({
                question,
                storedAnswer:
                    participantState.surveyState.answersByQuestionId.get(
                        question.id,
                    ),
                surveyIsOptional: activeSurveyConfig.isOptional,
            });
            if (
                formItem.isCurrentAnswerValid &&
                formItem.currentAnswer?.questionType === "choice"
            ) {
                respondents += 1;
                for (const slugId of formItem.currentAnswer.optionSlugIds) {
                    const count = optionCounts.get(slugId);
                    if (count !== undefined)
                        optionCounts.set(slugId, count + 1);
                }
            }
        }
        const overallOptionCounts = question.options.map((option) => ({
            optionId: option.slugId,
            option: option.optionText,
            count: optionCounts.get(option.slugId) ?? 0,
        }));

        hasPublicAggregateSuppressionEnabled ||=
            question.isPublicAggregateSuppressionEnabled;
        const isOverallSuppressed = shouldSuppressPublicSurveyAggregateBlock({
            optionCounts: overallOptionCounts,
            isPublicAggregateSuppressionEnabled:
                question.isPublicAggregateSuppressionEnabled,
        });
        suppressedRows.push(
            ...buildPublicSurveyAggregateBlockRows({
                question,
                optionCounts: overallOptionCounts,
                denominator: respondents,
                isSuppressed: isOverallSuppressed,
            }),
        );
        if (includeFullRows) {
            fullRows.push(
                ...buildPublicSurveyAggregateBlockRows({
                    question,
                    optionCounts: overallOptionCounts,
                    denominator: respondents,
                    isSuppressed: false,
                }),
            );
        }
    }

    return {
        suppressedRows,
        fullRows,
        hasPublicAggregateSuppressionEnabled,
    };
}
