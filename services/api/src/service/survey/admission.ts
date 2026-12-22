import { httpErrors } from "@fastify/sensible";
import { and, asc, eq, isNotNull, isNull, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationTable as activity,
    projectTable as project,
    surveyConfigTable as config,
    surveyQuestionTable as question,
    surveyQuestionContentTable as prompt,
    surveyQuestionOptionTable as option,
    surveyResponseTable as response,
} from "@/shared-backend/schema.js";
import type { SurveyQuestionRules } from "@/shared-backend/surveyAnswer.js";
import { zodSurveyQuestionConstraints } from "@/shared/types/zod.js";
import {
    statusFromQuestions,
    type SurveyConversationLookup,
} from "../participantProjectSurvey.js";
import { loadStoredSurveyAnswers } from "../surveyAnswerOptions.js";
import {
    answerProgress,
    markWithdrawalConfirmation,
} from "./answerProgress.js";

interface AdmissionQuestion extends SurveyQuestionRules {
    id: number;
    questionSlugId: string;
    optionSlugIds: string[];
}

export async function readSurveyAdmission({
    db,
    participantId,
    ...lookup
}: SurveyConversationLookup & {
    db: PostgresJsDatabase;
    participantId: string | undefined;
}) {
    const rows = await db
        .select({
            id: question.id,
            projectId: config.projectId,
            projectQuestionId: question.projectQuestionId,
            slug: question.slugId,
            required: question.isRequired,
            version: question.currentSemanticVersion,
            constraints: prompt.constraints,
            option: option.slugId,
            projectOption: option.projectOptionId,
            responseId: response.id,
            withdrawn: response.withdrawnAt,
        })
        .from(activity)
        .innerJoin(
            project,
            and(eq(project.id, activity.projectId), isNull(project.deletedAt)),
        )
        .leftJoin(
            config,
            and(
                isNull(config.deletedAt),
                or(
                    eq(config.conversationId, activity.id),
                    eq(config.projectId, activity.projectId),
                ),
            ),
        )
        .leftJoin(
            question,
            and(
                eq(question.surveyConfigId, config.id),
                isNotNull(question.currentContentId),
            ),
        )
        .leftJoin(prompt, eq(prompt.id, question.currentContentId))
        .leftJoin(
            option,
            and(
                eq(option.surveyQuestionId, question.id),
                isNotNull(option.currentContentId),
            ),
        )
        .leftJoin(
            response,
            participantId === undefined
                ? isNull(response.id)
                : and(
                      eq(response.participantId, participantId),
                      or(
                          eq(response.conversationId, config.conversationId),
                          eq(response.projectId, config.projectId),
                      ),
                  ),
        )
        .where(
            and(
                isNull(activity.deletedAt),
                "conversationId" in lookup
                    ? eq(activity.id, lookup.conversationId)
                    : and(
                          eq(activity.slugId, lookup.conversationSlugId),
                          eq(activity.isImporting, false),
                          isNotNull(activity.currentContentId),
                      ),
            ),
        )
        .orderBy(asc(config.projectId), asc(question.displayOrder));
    if (!rows.length) throw httpErrors.notFound("Conversation not found");
    const questions = new Map<number, AdmissionQuestion>();
    const responses = new Set<number>();
    const withdrawn = new Map<number, AdmissionQuestion[]>();
    for (const row of rows) {
        if (row.id === null) continue;
        if (row.slug === null || row.version === null || row.required === null)
            throw new Error("Incomplete survey question");
        let item = questions.get(row.id);
        if (!item) {
            item = {
                id: row.id,
                questionSlugId: row.projectQuestionId
                    ? `${String(row.projectId)}:${row.projectQuestionId}`
                    : row.slug,
                isRequired: row.required,
                currentSemanticVersion: row.version,
                constraints: zodSurveyQuestionConstraints.parse(
                    row.constraints,
                ),
                optionSlugIds: [],
            };
            questions.set(row.id, item);
            if (row.responseId !== null) {
                responses.add(row.responseId);
                if (row.withdrawn !== null) {
                    const scope = withdrawn.get(row.responseId) ?? [];
                    scope.push(item);
                    withdrawn.set(row.responseId, scope);
                }
            }
        }
        if (row.option !== null)
            item.optionSlugIds.push(row.projectOption ?? row.option);
        else if (!item.constraints.geography?.resolved)
            throw new Error("Incomplete survey question");
    }
    const saved = responses.size
        ? await loadStoredSurveyAnswers({
              db,
              scope: { surveyResponseIds: [...responses], admission: true },
          })
        : [];
    const answersByQuestionId = new Map(
        saved.map((a) => [a.surveyQuestionId, a]),
    );
    for (const scope of withdrawn.values())
        markWithdrawalConfirmation({ questions: scope, answersByQuestionId });
    return statusFromQuestions(
        [...questions.values()].map((question) =>
            answerProgress({
                questionSlugId: question.questionSlugId,
                question,
                answer: answersByQuestionId.get(question.id),
            }),
        ),
    );
}
