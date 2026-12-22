import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    surveyConfigTable,
    surveyGeographicChoiceTable,
    surveyQuestionTable as question,
    surveyQuestionContentTable as prompt,
    surveyQuestionOptionTable as option,
    surveyQuestionOptionContentTable as label,
} from "@/shared-backend/schema.js";
import { zodSurveyQuestionConstraints } from "@/shared/types/zod.js";
import { projectSurveySchema } from "@/shared/projectSurvey.js";
import { isSingleChoice } from "@/shared/surveyChoice.js";

export async function loadSurveyQuestions({
    db,
    surveyConfig,
}: {
    db: PostgresJsDatabase;
    surveyConfig: Pick<
        typeof surveyConfigTable.$inferSelect,
        "id" | "currentRevision"
    >;
}) {
    const questionRows = await db
        .select({
            id: question.id,
            bookmarkSlugId: question.slugId,
            projectQuestionId: question.projectQuestionId,
            questionType: question.questionType,
            choiceDisplay: question.choiceDisplay,
            publicId: prompt.publicId,
            currentSemanticVersion: question.currentSemanticVersion,
            displayOrder: question.displayOrder,
            isRequired: question.isRequired,
            isPublicAggregateSuppressionEnabled:
                question.isPublicAggregateSuppressionEnabled,
            questionText: prompt.questionText,
            constraints: prompt.constraints,
        })
        .from(question)
        .innerJoin(prompt, eq(question.currentContentId, prompt.id))
        .where(eq(question.surveyConfigId, surveyConfig.id))
        .orderBy(asc(question.displayOrder));

    const questions = questionRows.map((row) => ({
        ...row,
        constraints: zodSurveyQuestionConstraints.parse(row.constraints),
    }));
    const questionIds = questions.map((q) => q.id);
    const directoryIds = questions
        .filter((q) => q.constraints.geography?.resolved)
        .map((q) => q.id);
    const optionRows =
        questionIds.length === 0
            ? []
            : await db
                  .select({
                      questionId: option.surveyQuestionId,
                      id: option.id,
                      slugId: option.slugId,
                      projectOptionId: option.projectOptionId,
                      allowsText: option.allowsText,
                      displayOrder: option.displayOrder,
                      optionText: label.optionText,
                  })
                  .from(option)
                  .innerJoin(label, eq(option.currentContentId, label.id))
                  .where(inArray(option.surveyQuestionId, questionIds))
                  .orderBy(asc(option.displayOrder));

    type ActiveOption = Omit<
        (typeof optionRows)[number],
        "questionId" | "projectOptionId"
    >;
    const mappings = directoryIds.length
        ? await db
              .select({ id: option.id, code: surveyGeographicChoiceTable.code })
              .from(option)
              .innerJoin(
                  surveyGeographicChoiceTable,
                  eq(surveyGeographicChoiceTable.optionId, option.id),
              )
              .where(
                  and(
                      inArray(option.surveyQuestionId, directoryIds),
                      isNotNull(option.currentContentId),
                  ),
              )
        : [];
    const codes = new Map(
        mappings.map(({ id, code }) => [id, `geo:${code ?? "!"}`]),
    );
    const optionsByQuestionId = new Map<
        number,
        (ActiveOption & { geographicId?: string })[]
    >();
    for (const { questionId, projectOptionId, ...row } of optionRows) {
        const options = optionsByQuestionId.get(questionId) ?? [];
        const geographicId = codes.get(row.id);
        options.push({
            ...row,
            slugId: projectOptionId ?? row.slugId,
            ...(geographicId && { geographicId }),
        });
        optionsByQuestionId.set(questionId, options);
    }

    return {
        id: surveyConfig.id,
        currentRevision: surveyConfig.currentRevision,
        questions: questions.map(({ projectQuestionId, ...row }) => {
            const options = optionsByQuestionId.get(row.id);
            if (!options && !directoryIds.includes(row.id))
                throw new Error("Active survey question has no options");
            return {
                ...row,
                slugId: projectQuestionId ?? row.bookmarkSlugId,
                options: options ?? [],
            };
        }),
    };
}

export async function readProjectSurveyConfig({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
}) {
    const configs = await db
        .select()
        .from(surveyConfigTable)
        .where(eq(surveyConfigTable.projectId, projectId))
        .orderBy(desc(surveyConfigTable.id))
        .limit(1);
    const latest = configs.at(0);
    if (latest?.deletedAt !== null)
        return {
            surveyRevision: latest ? latest.currentRevision : 0,
            survey: undefined,
            surveyQuestionSlugIds: {},
        };
    const config = await loadSurveyQuestions({ db, surveyConfig: latest });
    return {
        surveyRevision: config.currentRevision,
        survey: projectSurveyDefinition(config),
        surveyQuestionSlugIds: Object.fromEntries(
            config.questions.map((q) => [q.slugId, q.bookmarkSlugId]),
        ),
    };
}

export function projectSurveyDefinition(
    config: Awaited<ReturnType<typeof loadSurveyQuestions>>,
) {
    return projectSurveySchema.parse({
        questions: config.questions.map((q) => ({
            id: q.slugId,
            prompt: q.questionText,
            geography: q.constraints.geography,
            semanticVersion:
                q.currentSemanticVersion === 1
                    ? undefined
                    : q.currentSemanticVersion,
            required: q.isRequired,
            isPublicAggregateSuppressionEnabled:
                q.isPublicAggregateSuppressionEnabled,
            multiple: !isSingleChoice(q.constraints),
            minSelections: q.constraints.minSelections,
            maxSelections: isSingleChoice(q.constraints)
                ? undefined
                : q.constraints.maxSelections,
            options: q.constraints.geography?.resolved
                ? []
                : q.options.map((o) => ({
                      id: o.slugId,
                      label: o.optionText,
                      allowsText: o.allowsText ? true : undefined,
                  })),
        })),
    });
}
