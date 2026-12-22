import { httpErrors } from "@fastify/sensible";
import { saveChangedAnswer, type AnswerChange } from "./survey/saveAnswer.js";
import {
    loadStoredSurveyAnswers,
    withdrawOwnedSurveyResponse,
} from "./surveyAnswerOptions.js";
import type {
    ActiveSurveyQuestionRecord,
    StoredSurveyAnswer,
} from "./surveyParticipation.js";
import { loadSurveyQuestions } from "./survey/questions.js";
import { hasCompletedQuestion } from "./survey/answerProgress.js";
import {
    deriveSurveyQuestionFormItem,
    questionAnswerState,
} from "./survey/form.js";
import {
    lockProjectSurveyActivities,
    refreshProjectSurveyAnalysis,
    wakeProjectSurveyAnalysis,
} from "./projectSurveyAnalysis.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import {
    and,
    desc,
    eq,
    getColumns,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    surveyConfigTable,
    userDisplayLanguageTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    SurveyQuestionFormItem,
    SurveyGateSummary,
    SurveyRouteResolution,
} from "@/shared/types/zod.js";
import type {
    SurveyAnswerRecovery,
    SurveyFormSnapshot,
} from "@/shared/types/dto.js";
import { readProjectSurveyTranslations } from "./projectSurveyTranslation.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";

interface ProjectQuestion {
    question: ActiveSurveyQuestionRecord;
    questionSlugId: string;
    answer?: StoredSurveyAnswer;
}

export type SurveyConversationLookup =
    | { conversationId: number }
    | { conversationSlugId: string };

export async function loadSurveyDefinitions({
    db,
    ...lookup
}: { db: PostgresJsDatabase } & SurveyConversationLookup) {
    const project = db
        .select({
            id: surveyConfigTable.id,
            currentRevision: surveyConfigTable.currentRevision,
            deletedAt: surveyConfigTable.deletedAt,
        })
        .from(surveyConfigTable)
        .where(eq(surveyConfigTable.projectId, conversationTable.projectId))
        .orderBy(desc(surveyConfigTable.id))
        .limit(1)
        .as("project_survey");
    const activity = db
        .select({
            id: surveyConfigTable.id,
            currentRevision: surveyConfigTable.currentRevision,
            deletedAt: surveyConfigTable.deletedAt,
        })
        .from(surveyConfigTable)
        .where(eq(surveyConfigTable.conversationId, conversationTable.id))
        .orderBy(desc(surveyConfigTable.id))
        .limit(1)
        .as("activity_survey");
    const rows = await db
        .select({
            conversationId: conversationTable.id,
            projectId: conversationTable.projectId,
            assignmentRevision: conversationTable.surveyRevisionOffset,
            activity: getColumns(activity),
            project: getColumns(project),
        })
        .from(conversationTable)
        .leftJoinLateral(activity, sql`true`)
        .leftJoinLateral(project, sql`true`)
        .where(
            "conversationId" in lookup
                ? eq(conversationTable.id, lookup.conversationId)
                : and(
                      eq(conversationTable.slugId, lookup.conversationSlugId),
                      readableAnalysisConversationCondition(db),
                  ),
        )
        .limit(1);
    const definitions = rows.at(0);
    if (!definitions) throw httpErrors.notFound("Conversation not found");
    const latest = definitions.project;
    const config =
        latest?.deletedAt === null
            ? await loadSurveyQuestions({ db, surveyConfig: latest })
            : undefined;
    return {
        ...definitions,
        project: latest && {
            projectId: definitions.projectId,
            revision: latest.currentRevision,
            config,
        },
    };
}

export async function hasConfiguredSurvey({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    const configs = await db
        .select({ id: surveyConfigTable.id })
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
        )
        .limit(1);
    return configs.length > 0;
}

export async function loadParticipantProjectSurvey({
    db,
    latest,
    participantId,
}: {
    db: PostgresJsDatabase;
    latest: Awaited<ReturnType<typeof loadSurveyDefinitions>>["project"];
    participantId: string | undefined;
}) {
    if (!latest) return undefined;
    const questions = latest.config?.questions ?? [];
    const answers =
        questions.length > 0 && participantId !== undefined
            ? await loadStoredSurveyAnswers({
                  db,
                  scope: {
                      projectId: latest.projectId,
                      userIds: [participantId],
                  },
                  participantQuestions: questions,
              })
            : [];
    const byId = new Map(
        answers.map((answer) => [answer.surveyQuestionId, answer]),
    );
    return {
        projectId: latest.projectId,
        revision: latest.revision,
        questions: questions.map(
            (question): ProjectQuestion => ({
                question,
                questionSlugId: `${String(latest.projectId)}:${question.slugId}`,
                answer: byId.get(question.id),
            }),
        ),
    };
}

function projectAnswerState({
    question,
    questionSlugId,
    answer,
}: ProjectQuestion) {
    return questionAnswerState({
        question,
        questionSlugId,
        storedAnswer: answer,
    });
}

function projectQuestionFormItem({
    question,
    questionSlugId,
    answer,
}: ProjectQuestion) {
    return deriveSurveyQuestionFormItem({
        scope: "project",
        question,
        questionSlugId,
        storedAnswer: answer,
    });
}

export async function saveParticipantProjectAnswer({
    db,
    project,
    question,
    change,
    userId,
    now,
}: {
    db: PostgresTransaction;
    project: NonNullable<ParticipantProjectSurvey>;
    question: ProjectQuestion;
    change: AnswerChange;
    userId: string;
    now: Date;
}) {
    const { projectId } = project;
    const targets = await lockProjectSurveyActivities({
        db,
        projectId,
        userId,
        writeInOnly:
            change.kind === "edit_text" &&
            !question.answer?.requiresConfirmation,
    });
    const { savedAnswer, savedResponse } = await saveChangedAnswer({
        db,
        owner: { projectId },
        userId,
        question: question.question,
        change,
        now,
    });
    question.answer = savedAnswer;
    return {
        savedResponse,
        complete: project.questions.every((q) =>
            hasCompletedQuestion(projectAnswerState(q)),
        ),
        refreshes: await refreshProjectSurveyAnalysis(targets),
    };
}

export async function withdrawProjectSurveyResponse({
    db,
    valkey,
    userId,
    projectId,
    now,
}: {
    db: PostgresJsDatabase;
    valkey?: Valkey;
    userId: string;
    projectId: number;
    now: Date;
}) {
    const refreshes = await getPrimaryDatabase(db).transaction(async (tx) => {
        await lockActiveSurveyParticipant({ db: tx, userId });
        return await withdrawProjectAnswersInTransaction({
            db: tx,
            userId,
            projectId,
            now,
        });
    });
    await wakeProjectSurveyAnalysis({ refreshes, valkey });
}

export async function lockActiveSurveyParticipant({
    db,
    userId,
}: {
    db: PostgresTransaction;
    userId: string;
}) {
    const rows = await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(
            and(
                eq(userTable.id, userId),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
            ),
        )
        .for("no key update");
    if (rows.length === 0)
        throw httpErrors.unauthorized("Inactive survey participant");
}

export async function withdrawProjectAnswersInTransaction({
    db,
    userId,
    projectId,
    now,
}: {
    db: PostgresTransaction;
    userId: string;
    projectId: number;
    now: Date;
}) {
    const targets = await lockProjectSurveyActivities({
        db,
        projectId,
        userId,
    });
    const withdrawn = await withdrawOwnedSurveyResponse({
        db,
        owner: { projectId },
        userId,
        now,
    });
    if (!withdrawn) return undefined;
    return await refreshProjectSurveyAnalysis(targets);
}

type ParticipantProjectSurvey = Awaited<
    ReturnType<typeof loadParticipantProjectSurvey>
>;

export async function readParticipantProjectSurveyDisplay({
    db,
    project,
    conversationSlugId,
    participantId,
    headerDisplayLanguage,
    displayLanguageSource = "account",
}: {
    db: PostgresTransaction;
    project: NonNullable<ParticipantProjectSurvey>;
    conversationSlugId: string;
    participantId: string | undefined;
    headerDisplayLanguage: SupportedDisplayLanguageCodes;
    displayLanguageSource?: "account" | "request";
}) {
    const stored =
        participantId && displayLanguageSource === "account"
            ? await db
                  .select({ language: userDisplayLanguageTable.languageCode })
                  .from(userDisplayLanguageTable)
                  .where(eq(userDisplayLanguageTable.userId, participantId))
            : [];
    const translations = await readProjectSurveyTranslations({
        db,
        projectId: project.projectId,
        revision: project.revision,
        questions: project.questions.map(({ question }) => ({
            id: question.slugId,
            options: question.constraints.geography?.resolved
                ? []
                : question.options.map((option) => ({ id: option.slugId })),
        })),
        scope: {
            kind: "activity",
            conversationSlugId,
            displayLanguage: stored.at(0)?.language ?? headerDisplayLanguage,
        },
    });
    return new Map(
        project.questions.map(({ question, questionSlugId }) => [
            questionSlugId,
            {
                sourceVersion: question.publicId,
                bundle: translations.get(question.slugId),
            },
        ]),
    );
}

type QuestionProgress = Pick<
    SurveyQuestionFormItem,
    "questionSlugId" | "isCurrentAnswerValid" | "isPassed" | "isStale"
>;

export function participantSurveyStatus({
    project,
    activityQuestions,
}: {
    project: ParticipantProjectSurvey;
    activityQuestions: QuestionProgress[];
}) {
    return statusFromQuestions([
        ...(project?.questions.map(projectAnswerState) ?? []),
        ...activityQuestions,
    ]);
}

export function participantSurveyRecovery({
    project,
    activityQuestions,
    formVersion,
}: {
    project: ParticipantProjectSurvey;
    activityQuestions: SurveyQuestionFormItem[];
    formVersion: Pick<SurveyFormSnapshot, "surveyConfigId" | "currentRevision">;
}): SurveyAnswerRecovery {
    const questions = [
        ...(project?.questions.map(projectQuestionFormItem) ?? []),
        ...activityQuestions,
    ].map((q, displayOrder) => ({ ...q, displayOrder }));
    const { surveyGate, routeResolution } = statusFromQuestions(questions);
    if (routeResolution.kind === "none")
        return { kind: "no_survey", surveyGate, routeResolution };
    const form: SurveyFormSnapshot = {
        success: true,
        questions,
        surveyGate,
        ...formVersion,
        projectSurvey: project?.questions.length
            ? { projectId: project.projectId, revision: project.revision }
            : undefined,
    };
    return { kind: "survey", form, routeResolution };
}

export function statusFromQuestions(questions: QuestionProgress[]): {
    surveyGate: SurveyGateSummary;
    routeResolution: SurveyRouteResolution;
} {
    if (!questions.length)
        return {
            routeResolution: { kind: "none" },
            surveyGate: {
                hasSurvey: false,
                status: "no_survey",
                canParticipate: true,
            },
        };
    const pending = questions.find((q) => !hasCompletedQuestion(q));
    const surveyGate: SurveyGateSummary = {
        hasSurvey: true,
        canParticipate: !pending,
        status: !pending
            ? "complete_valid"
            : questions.some((q) => q.isStale)
              ? "needs_update"
              : questions.some(hasCompletedQuestion)
                ? "in_progress"
                : "not_started",
    };
    const routeResolution: SurveyRouteResolution = pending
        ? { kind: "question", questionSlugId: pending.questionSlugId }
        : { kind: "summary" };
    return { surveyGate, routeResolution };
}
