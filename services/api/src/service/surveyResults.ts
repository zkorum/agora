import { surveyQuestionRules } from "./survey/form.js";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import {
    comparisonAnswerTable,
    comparisonResponseTable,
    opinionModerationTable,
    opinionTable,
    surveyResponseTable,
    userTable,
    voteTable,
} from "@/shared-backend/schema.js";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "@/shared/shared.js";
import { surveyAnswerState } from "@/shared-backend/surveyAnswer.js";
import { loadStoredSurveyAnswers } from "@/service/surveyAnswerOptions.js";
import type {
    ConversationType,
    SurveyCompletionCounts,
    SurveyAggregateRow as PublicSurveyAggregateRow,
} from "@/shared/types/zod.js";
import {
    deriveSurveyGate,
    surveyAllowsExistingParticipation,
    getActiveSurveyConfigRecord,
    type ActiveSurveyConfigRecord,
    type LatestActivitySurvey,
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
    latestActivity,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    conversationType?: ConversationType;
    participantIds?: Set<string>;
    latestActivity?: LatestActivitySurvey;
}): Promise<SurveyResultsContext> {
    const activeSurveyConfig = await getActiveSurveyConfigRecord({
        db,
        conversationId,
        latestActivity,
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
            await loadStoredSurveyAnswers({ db, scope: { surveyResponseIds } }),
    });

    const answersByResponseId = new Map<
        number,
        Map<number, StoredSurveyAnswer>
    >();
    for (const answer of answerRows) {
        const answersByQuestionId =
            answersByResponseId.get(answer.surveyResponseId) ??
            new Map<number, StoredSurveyAnswer>();
        answersByQuestionId.set(answer.surveyQuestionId, answer);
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

function createSurveyTally(questions: ActiveSurveyConfigRecord["questions"]) {
    const byId = new Map(
        questions.map((question) => [
            question.id,
            {
                question,
                rules: surveyQuestionRules(question),
                respondents: 0,
                options: new Map(
                    question.options.map(({ slugId, optionText }) => [
                        slugId,
                        { optionId: slugId, option: optionText, count: 0 },
                    ]),
                ),
            },
        ]),
    );

    function record({
        questionId,
        answer,
    }: {
        questionId: number;
        answer: StoredSurveyAnswer;
    }) {
        const tally = byId.get(questionId);
        if (
            !tally ||
            surveyAnswerState({ question: tally.rules, answer }) !== "answered"
        )
            return;
        tally.respondents++;
        for (const id of answer.optionSlugIds) {
            const option = tally.options.get(id);
            if (option) option.count++;
        }
    }

    function rows({
        publicAudience,
        surveyScope,
    }: {
        publicAudience: boolean;
        surveyScope?: "activity" | "project";
    }) {
        return Array.from(byId.values()).flatMap(
            ({ question, options, respondents }) => {
                const directory = question.constraints.geography?.resolved;
                const optionCounts = [...options.values()].filter(
                    (option) => !directory || option.count > 0,
                );
                const isSuppressed =
                    publicAudience &&
                    shouldSuppressPublicSurveyAggregateBlock({
                        optionCounts,
                        isPublicAggregateSuppressionEnabled:
                            question.isPublicAggregateSuppressionEnabled,
                    });
                if (directory && isSuppressed) return [];
                return buildPublicSurveyAggregateBlockRows({
                    question,
                    surveyScope,
                    optionCounts,
                    denominator: respondents,
                    isSuppressed,
                });
            },
        );
    }
    return { record, rows };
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
    const questions = context.activeSurveyConfig?.questions ?? [];
    const tally = createSurveyTally(questions);
    for (const { surveyState } of getCountedParticipantStates({ context })) {
        const included = includePartialResponses
            ? surveyState.response?.withdrawnAt === null
            : surveyAllowsExistingParticipation(surveyState);
        if (!included) continue;
        for (const [questionId, answer] of surveyState.answersByQuestionId)
            tally.record({ questionId, answer });
    }
    return {
        suppressedRows: tally.rows({ publicAudience: true }),
        fullRows: includeFullRows ? tally.rows({ publicAudience: false }) : [],
        hasPublicAggregateSuppressionEnabled: questions.some(
            (q) => q.isPublicAggregateSuppressionEnabled,
        ),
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
    survey: ActiveSurveyConfigRecord;
    projectId: number;
    participantIds: Set<string>;
    publicAudience: boolean;
}): Promise<PublicSurveyAggregateRow[]> {
    const tally = createSurveyTally(survey.questions);
    const answers = await loadRowsInIdBatches({
        ids: [...participantIds],
        loadBatch: async (ids) =>
            await loadStoredSurveyAnswers({
                db,
                scope: { projectId, userIds: ids },
            }),
    });
    for (const answer of answers)
        tally.record({ questionId: answer.surveyQuestionId, answer });
    return tally.rows({ publicAudience, surveyScope: "project" });
}
