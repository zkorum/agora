import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import {
    comparisonAnswerTable,
    comparisonResponseTable,
    projectSurveyAnswerTable,
    opinionModerationTable,
    opinionTable,
    surveyAnswerTable,
    surveyResponseTable,
    userTable,
    voteTable,
} from "@/shared-backend/schema.js";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "@/shared/shared.js";
import type { ProjectSurvey } from "@/shared/projectSurvey.js";
import { isValidSurveySelection } from "@/shared/surveyChoice.js";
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
} from "@/service/surveyParticipation.js";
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
        // A single input batch can return more rows than JS allows arguments.
        const batch = await loadBatch(
            ids.slice(offset, offset + SURVEY_QUERY_ID_BATCH_SIZE),
        );
        for (const row of batch) rows.push(row);
    }
    return rows;
}

export async function loadSurveyResultsContext({
    db,
    conversationId,
    conversationType = "polis",
    participantIds,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    conversationType?: ConversationType;
    participantIds?: Set<string>;
}): Promise<SurveyResultsContext> {
    const activeSurveyConfig = await getActiveSurveyConfigRecord({
        db,
        conversationId,
    });

    if (activeSurveyConfig === undefined) {
        return {
            activeSurveyConfig: undefined,
            participantIds: participantIds ?? new Set(),
            participantStates: [],
        };
    }

    const countedParticipantIds =
        participantIds ??
        (await loadSurveyCountedParticipantIds({
            db,
            conversationId,
            conversationType,
        }));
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
            optionSlugIds: optionsByAnswerId.get(answer.answerId) ?? [],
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

export function shouldSuppressPublicSurveyAggregateBlock({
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

export function buildPublicSurveyAggregateBlockRows({
    question,
    surveyScope,
    optionCounts,
    denominator,
    isSuppressed,
}: {
    question: Pick<
        ActiveSurveyConfigRecord["questions"][number],
        | "slugId"
        | "questionType"
        | "questionText"
        | "isPublicAggregateSuppressionEnabled"
    >;
    surveyScope?: "project" | "activity";
    optionCounts: SurveyAggregatePublicOptionCount[];
    denominator: number;
    isSuppressed: boolean;
}): PublicSurveyAggregateRow[] {
    return optionCounts.map((optionCount) => ({
        scope: "overall",
        ...(surveyScope === undefined ? {} : { surveyScope }),
        clusterId: "",
        clusterLabel: "",
        questionId: question.slugId,
        questionType: question.questionType,
        question: question.questionText,
        optionId: optionCount.optionId,
        option: optionCount.option,
        count: isSuppressed ? undefined : optionCount.count,
        respondentCount: isSuppressed ? undefined : denominator,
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
    includePartialResponses = false,
}: {
    context: SurveyResultsContext;
    includeFullRows: boolean;
    includePartialResponses?: boolean;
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
    const countedParticipantStates = participantStates.filter(
        (participantState) =>
            includePartialResponses
                ? participantState.surveyState.response?.withdrawnAt === null
                : participantState.surveyGate.status === "complete_valid",
    );
    const suppressedRows: PublicSurveyAggregateRow[] = [];
    const fullRows: PublicSurveyAggregateRow[] = [];
    let hasPublicAggregateSuppressionEnabled = false;

    for (const question of questions) {
        const optionCounts = new Map(
            question.options.map((option) => [option.slugId, 0]),
        );
        let respondents = 0;
        for (const participantState of countedParticipantStates) {
            const storedAnswer =
                participantState.surveyState.answersByQuestionId.get(
                    question.id,
                );
            // Partial reports count valid answers to this version, including
            // optional questions whose stale answer need not block participation.
            if (
                includePartialResponses &&
                storedAnswer?.answeredQuestionSemanticVersion !==
                    question.currentSemanticVersion
            )
                continue;
            const formItem = deriveSurveyQuestionFormItem({
                question,
                storedAnswer,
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

export async function buildProjectSurveyAggregateRows({
    db,
    survey,
    projectId,
    participantIds,
    publicAudience,
}: {
    db: PostgresJsDatabase;
    survey: ProjectSurvey;
    projectId: number;
    participantIds: Set<string>;
    publicAudience: boolean;
}): Promise<PublicSurveyAggregateRow[]> {
    const questions = new Map(
        survey.questions.map((question) => [
            question.id,
            {
                question,
                respondentCount: 0,
                options: new Map(
                    question.options.map((option) => [
                        option.id,
                        { optionId: option.id, option: option.label, count: 0 },
                    ]),
                ),
            },
        ]),
    );
    if (questions.size === 0) return [];
    const answers = await loadRowsInIdBatches({
        ids: [...participantIds],
        loadBatch: async (ids) =>
            await db
                .select({
                    questionId: projectSurveyAnswerTable.questionId,
                    selectedOptionIds:
                        projectSurveyAnswerTable.selectedOptionIds,
                    semanticVersion: projectSurveyAnswerTable.semanticVersion,
                })
                .from(projectSurveyAnswerTable)
                .where(
                    and(
                        eq(projectSurveyAnswerTable.projectId, projectId),
                        inArray(projectSurveyAnswerTable.userId, ids),
                        inArray(projectSurveyAnswerTable.questionId, [
                            ...questions.keys(),
                        ]),
                        isNull(projectSurveyAnswerTable.deletedAt),
                    ),
                ),
    });
    for (const answer of answers) {
        const tally = questions.get(answer.questionId);
        if (tally === undefined) continue;
        const { question, options } = tally;
        if (
            answer.semanticVersion !== (question.semanticVersion ?? 1) ||
            answer.selectedOptionIds.length === 0 ||
            !isValidSurveySelection({
                selected: answer.selectedOptionIds,
                available: [...options.keys()],
                minSelections: question.minSelections,
                maxSelections: question.multiple ? question.maxSelections : 1,
            })
        )
            continue;
        tally.respondentCount += 1;
        for (const optionId of answer.selectedOptionIds) {
            const option = options.get(optionId);
            if (option !== undefined) option.count += 1;
        }
    }
    return [...questions.values()].flatMap(
        ({ question, respondentCount, options }) => {
            const optionCounts = [...options.values()];
            return buildPublicSurveyAggregateBlockRows({
                question: {
                    slugId: question.id,
                    questionText: question.prompt,
                    questionType: "choice",
                    isPublicAggregateSuppressionEnabled:
                        question.isPublicAggregateSuppressionEnabled,
                },
                surveyScope: "project",
                optionCounts,
                denominator: respondentCount,
                isSuppressed:
                    publicAudience &&
                    shouldSuppressPublicSurveyAggregateBlock({
                        optionCounts,
                        isPublicAggregateSuppressionEnabled:
                            question.isPublicAggregateSuppressionEnabled,
                    }),
            });
        },
    );
}
