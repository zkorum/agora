/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, asc, or, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    meetsSurveyRequirements,
    type SavedSurveyAnswer,
} from "./surveyAnswer.js";
import { zodSurveyQuestionConstraints } from "@/shared/types/zod.js";
import {
    conversationTable,
    surveyAnswerOptionTable,
    surveyAnswerTable,
    surveyConfigTable,
    surveyQuestionContentTable,
    surveyQuestionOptionContentTable,
    surveyQuestionOptionTable,
    surveyQuestionTable,
    surveyResponseTable,
} from "./schema.js";

export type SurveyGateStatus =
    | "no_survey"
    | "not_started"
    | "in_progress"
    | "needs_update"
    | "complete_valid"
    | "withdrawn";

export function shouldRecomputeAnalysisForSurveyConfigChange({
    previousRequiresSurvey,
    nextRequiresSurvey,
    didQuestionEligibilityChange,
}: {
    previousRequiresSurvey: boolean;
    nextRequiresSurvey: boolean;
    didQuestionEligibilityChange: boolean;
}): boolean {
    if (previousRequiresSurvey !== nextRequiresSurvey) {
        return true;
    }
    if (!previousRequiresSurvey && !nextRequiresSurvey) {
        return false;
    }
    return didQuestionEligibilityChange;
}

export async function getEligibleParticipantIdsForAnalysis({
    db,
    conversationId,
    candidateParticipantIds: candidates,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    candidateParticipantIds:
        | readonly string[]
        | (() => Promise<readonly string[]>);
}): Promise<Set<string> | undefined> {
    const configs = await db
        .select({
            id: surveyConfigTable.id,
            projectId: surveyConfigTable.projectId,
        })
        .from(conversationTable)
        .innerJoin(
            surveyConfigTable,
            or(
                eq(surveyConfigTable.conversationId, conversationTable.id),
                eq(surveyConfigTable.projectId, conversationTable.projectId),
            ),
        )
        .where(
            and(
                eq(conversationTable.id, conversationId),
                isNull(surveyConfigTable.deletedAt),
            ),
        );
    if (!configs.length) return undefined;
    const ids = [
        ...new Set(
            typeof candidates === "function" ? await candidates() : candidates,
        ),
    ];
    const questionRows = await db
        .select({
            questionId: surveyQuestionTable.id,
            currentSemanticVersion: surveyQuestionTable.currentSemanticVersion,
            isRequired: surveyQuestionTable.isRequired,
            constraints: surveyQuestionContentTable.constraints,
        })
        .from(surveyQuestionTable)
        .innerJoin(
            surveyQuestionContentTable,
            eq(
                surveyQuestionTable.currentContentId,
                surveyQuestionContentTable.id,
            ),
        )
        .where(
            and(
                inArray(
                    surveyQuestionTable.surveyConfigId,
                    configs.map((c) => c.id),
                ),
                isNotNull(surveyQuestionTable.currentContentId),
            ),
        )
        .orderBy(asc(surveyQuestionTable.displayOrder));

    const questionIds = questionRows.map((question) => question.questionId);
    const optionRows =
        questionIds.length === 0
            ? []
            : await db
                  .select({
                      questionId: surveyQuestionOptionTable.surveyQuestionId,
                      optionSlugId: surveyQuestionOptionTable.slugId,
                  })
                  .from(surveyQuestionOptionTable)
                  .innerJoin(
                      surveyQuestionOptionContentTable,
                      eq(
                          surveyQuestionOptionTable.currentContentId,
                          surveyQuestionOptionContentTable.id,
                      ),
                  )
                  .where(
                      and(
                          inArray(
                              surveyQuestionOptionTable.surveyQuestionId,
                              questionIds,
                          ),
                          isNotNull(surveyQuestionOptionTable.currentContentId),
                      ),
                  );

    const optionSlugIdsByQuestionId = new Map<number, string[]>();
    for (const option of optionRows) {
        const optionSlugIds =
            optionSlugIdsByQuestionId.get(option.questionId) ?? [];
        optionSlugIds.push(option.optionSlugId);
        optionSlugIdsByQuestionId.set(option.questionId, optionSlugIds);
    }

    const questions = questionRows.map((question) => ({
        id: question.questionId,
        currentSemanticVersion: question.currentSemanticVersion,
        isRequired: question.isRequired,
        constraints: zodSurveyQuestionConstraints.parse(question.constraints),
        optionSlugIds: optionSlugIdsByQuestionId.get(question.questionId) ?? [],
    }));
    if (questions.length === 0) return undefined;

    const projectId = configs.find(
        (config) => config.projectId !== null,
    )?.projectId;
    const scope = or(
        configs.some((config) => config.projectId === null)
            ? eq(surveyResponseTable.conversationId, conversationId)
            : undefined,
        projectId != null
            ? eq(surveyResponseTable.projectId, projectId)
            : undefined,
    );
    const eligibleParticipantIds = new Set<string>();
    const batchSize = 1000;
    for (let offset = 0; offset < ids.length; offset += batchSize) {
        const batch = ids.slice(offset, offset + batchSize);
        const rows = await db
            .select({
                participantId: surveyResponseTable.participantId,
                withdrawnAt: surveyResponseTable.withdrawnAt,
                questionId: surveyAnswerTable.surveyQuestionId,
                answeredQuestionSemanticVersion:
                    surveyAnswerTable.answeredQuestionSemanticVersion,
                optionSlugId: surveyQuestionOptionTable.slugId,
            })
            .from(surveyResponseTable)
            .leftJoin(
                surveyAnswerTable,
                and(
                    eq(
                        surveyAnswerTable.surveyResponseId,
                        surveyResponseTable.id,
                    ),
                    isNull(surveyAnswerTable.deletedAt),
                    inArray(surveyAnswerTable.surveyQuestionId, questionIds),
                ),
            )
            .leftJoin(
                surveyAnswerOptionTable,
                and(
                    eq(
                        surveyAnswerOptionTable.surveyAnswerId,
                        surveyAnswerTable.id,
                    ),
                    isNull(surveyAnswerOptionTable.deletedAt),
                ),
            )
            .leftJoin(
                surveyQuestionOptionTable,
                eq(
                    surveyQuestionOptionTable.id,
                    surveyAnswerOptionTable.surveyQuestionOptionId,
                ),
            )
            .where(
                and(scope, inArray(surveyResponseTable.participantId, batch)),
            );

        const answersByParticipant = new Map<
            string,
            Map<number, SavedSurveyAnswer>
        >();
        const withdrawn = new Set<string>();
        for (const row of rows) {
            if (row.withdrawnAt !== null) withdrawn.add(row.participantId);
            if (
                row.questionId === null ||
                row.answeredQuestionSemanticVersion === null
            )
                continue;
            const answersByQuestionId =
                answersByParticipant.get(row.participantId) ??
                new Map<number, SavedSurveyAnswer>();
            const answer: SavedSurveyAnswer = answersByQuestionId.get(
                row.questionId,
            ) ?? {
                answeredQuestionSemanticVersion:
                    row.answeredQuestionSemanticVersion,
                optionSlugIds: [],
            };
            if (row.optionSlugId !== null)
                answer.optionSlugIds.push(row.optionSlugId);
            answersByQuestionId.set(row.questionId, answer);
            answersByParticipant.set(row.participantId, answersByQuestionId);
        }

        for (const participantId of batch) {
            if (
                meetsSurveyRequirements({
                    questions,
                    answersByQuestionId:
                        answersByParticipant.get(participantId) ?? new Map(),
                    withdrawn: withdrawn.has(participantId),
                })
            ) {
                eligibleParticipantIds.add(participantId);
            }
        }
    }

    return eligibleParticipantIds;
}
