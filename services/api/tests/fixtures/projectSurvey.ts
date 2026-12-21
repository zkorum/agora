import { randomUUID } from "node:crypto";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { eq } from "drizzle-orm";
import { projectSurveySchema } from "../../src/shared/projectSurvey.js";
import {
    surveyConfigTable,
    surveyResponseTable,
} from "../../src/shared-backend/schema.js";
import { publishProjectQuestions } from "../../src/service/survey/definition.js";
import { loadSurveyQuestions } from "../../src/service/survey/questions.js";
import {
    saveChangedAnswer,
    planSurveyAnswer,
} from "../../src/service/survey/saveAnswer.js";
import type { StoredSurveyAnswer } from "../../src/service/surveyParticipation.js";

export async function seedProjectSurvey({
    db,
    projectId,
    questions,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    questions: {
        id: string;
        prompt?: string;
        options?: { id: string; label: string; allowsText?: boolean }[];
        isPublicAggregateSuppressionEnabled?: boolean;
    }[];
}) {
    const survey = projectSurveySchema.parse({
        questions: questions.map((q) => ({
            required: false,
            multiple: false,
            prompt: "How?",
            options: [
                { id: randomUUID(), label: "A" },
                { id: randomUUID(), label: "B" },
            ],
            ...q,
        })),
    });
    const config = await db.transaction(async (tx) => {
        await publishProjectQuestions({
            db: tx,
            projectId,
            revision: 1,
            survey,
            now: new Date(),
        });
        const [surveyConfig] = await tx
            .select()
            .from(surveyConfigTable)
            .where(eq(surveyConfigTable.projectId, projectId));
        return await loadSurveyQuestions({ db: tx, surveyConfig });
    });
    return async ({
        userId,
        questionId,
        choice,
        writeIn,
        previous,
        withdrawnAt,
    }: {
        userId: string;
        questionId: string;
        choice?: string;
        writeIn?: string;
        previous?: StoredSurveyAnswer;
        withdrawnAt?: Date;
    }) => {
        const question = config.questions.find((q) => q.slugId === questionId);
        if (!question) throw new Error("Missing survey question");
        const change = planSurveyAnswer({
            question,
            previous,
            submission:
                choice === undefined
                    ? null
                    : {
                          questionType: "choice",
                          optionSlugIds: [choice],
                          optionTextValues: writeIn
                              ? { [choice]: writeIn }
                              : undefined,
                      },
        });
        if (change.kind === "unchanged") {
            if (!previous) throw new Error("Missing previous survey answer");
            return previous;
        }
        return await db.transaction(async (tx) => {
            const { savedAnswer: answer, savedResponse } =
                await saveChangedAnswer({
                    db: tx,
                    owner: { projectId },
                    userId,
                    question,
                    change,
                    now: new Date(),
                });
            if (withdrawnAt)
                await tx
                    .update(surveyResponseTable)
                    .set({ withdrawnAt })
                    .where(eq(surveyResponseTable.id, savedResponse.id));
            if (!answer) throw new Error("Missing survey answer");
            return answer;
        });
    };
}
