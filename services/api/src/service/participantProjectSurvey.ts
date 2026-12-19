import { httpErrors } from "@fastify/sensible";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { surveyWriteIns } from "./surveyWriteIns.js";
import { refreshProjectSurveyAnalysis } from "./projectSurveyAnalysis.js";
import type { RankingRefreshTarget } from "./comparisonQueue.js";
import {
    and,
    desc,
    eq,
    getColumns,
    inArray,
    isNotNull,
    isNull,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    projectSurveyAnswerTable,
    projectSurveyRevisionTable,
    surveyConfigTable,
    userDisplayLanguageTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { ProjectSurveyQuestion } from "@/shared/projectSurvey.js";
import { isValidSurveySelection } from "@/shared/surveyChoice.js";
import type {
    SurveyQuestionFormItem,
    SurveyAnswerSubmission,
    SurveyGateSummary,
    SurveyRouteResolution,
} from "@/shared/types/zod.js";
import type {
    SurveyAnswerRecovery,
    SurveyFormSnapshot,
} from "@/shared/types/dto.js";
import { readProjectSurveyTranslations } from "./projectSurveyTranslation.js";

type Answer = Pick<
    typeof projectSurveyAnswerTable.$inferSelect,
    "selectedOptionIds" | "semanticVersion" | "optionTextValues"
>;
interface ProjectQuestion {
    definition: ProjectSurveyQuestion;
    questionSlugId: string;
    answer?: Answer;
}

export type SurveyConversationLookup =
    | { conversationId: number }
    | { conversationSlugId: string };

export async function loadSurveyDefinitions({
    db,
    ...lookup
}: { db: PostgresJsDatabase } & SurveyConversationLookup) {
    const revisions = projectSurveyRevisionTable;
    const project = db
        .select({
            projectId: revisions.projectId,
            revision: revisions.revision,
            definition: revisions.definition,
            sourceVersion: revisions.sourceVersion,
        })
        .from(revisions)
        .where(eq(revisions.projectId, conversationTable.projectId))
        .orderBy(desc(revisions.revision))
        .limit(1)
        .as("project_survey");
    // A replacement activity survey always gets a new id. Keep the latest
    // retired configuration for form versioning, without loading its questions.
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
            revisionOffset: conversationTable.surveyRevisionOffset,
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
                      eq(conversationTable.isImporting, false),
                      isNotNull(conversationTable.currentContentId),
                  ),
        )
        .limit(1);
    const definitions = rows.at(0);
    if (!definitions) throw httpErrors.notFound("Conversation not found");
    return definitions;
}

// Survey navigation depends on configuration, not response counts or completion.
export async function hasConfiguredSurvey(scope: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    const { activity, project } = await loadSurveyDefinitions(scope);
    return (
        activity?.deletedAt === null ||
        (project?.definition?.questions.length ?? 0) > 0
    );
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
    const questions = latest.definition?.questions ?? [];
    const answers =
        questions.length > 0 && participantId !== undefined
            ? await db
                  .select({
                      questionId: projectSurveyAnswerTable.questionId,
                      optionTextValues:
                          projectSurveyAnswerTable.optionTextValues,
                      selectedOptionIds:
                          projectSurveyAnswerTable.selectedOptionIds,
                      semanticVersion: projectSurveyAnswerTable.semanticVersion,
                  })
                  .from(projectSurveyAnswerTable)
                  .where(
                      and(
                          eq(
                              projectSurveyAnswerTable.projectId,
                              latest.projectId,
                          ),
                          eq(projectSurveyAnswerTable.userId, participantId),
                          inArray(
                              projectSurveyAnswerTable.questionId,
                              questions.map((q) => q.id),
                          ),
                          isNull(projectSurveyAnswerTable.deletedAt),
                      ),
                  )
            : [];
    const byId = new Map(answers.map((answer) => [answer.questionId, answer]));
    return {
        projectId: latest.projectId,
        revision: latest.revision,
        sourceVersion: latest.sourceVersion,
        questions: questions.map(
            (definition): ProjectQuestion => ({
                definition,
                questionSlugId: `${String(latest.projectId)}:${definition.id}`,
                answer: byId.get(definition.id),
            }),
        ),
    };
}

function validSelection({
    question,
    selected,
}: {
    question: ProjectSurveyQuestion;
    selected: readonly string[];
}): boolean {
    return isValidSurveySelection({
        selected,
        available: question.options.map((option) => option.id),
        minSelections: question.minSelections,
        maxSelections: question.multiple ? question.maxSelections : 1,
    });
}

function projectAnswerState({
    definition: q,
    questionSlugId,
    answer,
}: ProjectQuestion) {
    const version = q.semanticVersion ?? 1;
    const isPassed =
        answer !== undefined &&
        !q.required &&
        answer.selectedOptionIds.length === 0;
    const valid =
        answer !== undefined &&
        validSelection({ question: q, selected: answer.selectedOptionIds });
    const isStale =
        answer !== undefined &&
        (answer.semanticVersion !== version || (!isPassed && !valid));
    return {
        questionSlugId,
        isRequired: q.required,
        currentSemanticVersion: version,
        answeredQuestionSemanticVersion: isStale
            ? undefined
            : answer?.semanticVersion,
        isPassed: isPassed && !isStale,
        isMissingRequired: q.required && !valid && !isStale,
        isStale,
        isCurrentAnswerValid: valid && !isStale,
        currentAnswer:
            valid && !isStale
                ? {
                      questionType: "choice" as const,
                      optionSlugIds: answer.selectedOptionIds,
                      optionTextValues: answer.optionTextValues ?? undefined,
                  }
                : undefined,
    };
}

function projectQuestionFormItem(
    question: ProjectQuestion,
): SurveyQuestionFormItem {
    const q = question.definition;
    return {
        ...projectAnswerState(question),
        scope: "project",
        questionType: "choice",
        questionText: q.prompt,
        displayOrder: 0,
        choiceDisplay: "auto",
        isPublicAggregateSuppressionEnabled:
            q.isPublicAggregateSuppressionEnabled,
        constraints: {
            type: "choice",
            minSelections: q.minSelections,
            maxSelections: q.multiple ? q.maxSelections : 1,
        },
        options: q.options.map((option, displayOrder) => ({
            optionSlugId: option.id,
            optionText: option.label,
            allowsText: option.allowsText,
            displayOrder,
        })),
    };
}

export async function saveParticipantProjectAnswer({
    db,
    projectId,
    userId,
    question,
    answer,
    now,
}: {
    db: PostgresTransaction;
    projectId: number;
    userId: string;
    question: ProjectQuestion;
    answer: SurveyAnswerSubmission | null;
    now: Date;
}): Promise<{
    answer: Answer | undefined;
    comparisonRefreshes: RankingRefreshTarget[];
}> {
    const q = question.definition;
    if (
        answer !== null &&
        !validSelection({ question: q, selected: answer.optionSlugIds })
    )
        throw httpErrors.badRequest("Invalid project survey selection");
    if (answer === null && q.required && question.answer === undefined)
        return { answer: undefined, comparisonRefreshes: [] };
    const previous = question.answer;
    const optionTextValues =
        surveyWriteIns({
            answer,
            enabled: q.options
                .filter((option) => option.allowsText)
                .map((option) => option.id),
            previous:
                previous?.semanticVersion === (q.semanticVersion ?? 1)
                    ? previous.optionTextValues
                    : undefined,
        }) ?? null;
    const values = {
        optionTextValues,
        writeInVersion: optionTextValues ? randomUUID() : null,
        selectedOptionIds: answer?.optionSlugIds ?? [],
        semanticVersion: q.semanticVersion ?? 1,
        deletedAt: answer === null && q.required ? now : null,
    };
    const sameSelections =
        values.deletedAt === null &&
        previous?.semanticVersion === values.semanticVersion &&
        previous.selectedOptionIds.length === values.selectedOptionIds.length &&
        values.selectedOptionIds.every((id) =>
            previous.selectedOptionIds.includes(id),
        );
    if (
        sameSelections &&
        isDeepStrictEqual(previous.optionTextValues, optionTextValues)
    ) {
        return { answer: previous, comparisonRefreshes: [] };
    }
    await db
        .insert(projectSurveyAnswerTable)
        .values({ projectId, userId, questionId: q.id, ...values })
        .onConflictDoUpdate({
            target: [
                projectSurveyAnswerTable.projectId,
                projectSurveyAnswerTable.userId,
                projectSurveyAnswerTable.questionId,
            ],
            set: values,
        });
    const comparisonRefreshes = await refreshProjectSurveyAnalysis({
        db,
        projectId,
        userId,
        writeInOnly: sameSelections,
    });
    return {
        answer: values.deletedAt === null ? values : undefined,
        comparisonRefreshes,
    };
}

export async function withdrawProjectSurveyResponse({
    db,
    userId,
    projectId,
    now,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectId: number;
    now: Date;
}) {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        await lockActiveSurveyParticipant({ db: tx, userId });
        await withdrawProjectAnswersInTransaction({
            db: tx,
            userId,
            projectId,
            now,
        });
    });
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
    const withdrawn = await db
        .update(projectSurveyAnswerTable)
        .set({ deletedAt: now, optionTextValues: null, writeInVersion: null })
        .where(
            and(
                eq(projectSurveyAnswerTable.projectId, projectId),
                eq(projectSurveyAnswerTable.userId, userId),
                isNull(projectSurveyAnswerTable.deletedAt),
            ),
        );
    if (withdrawn.count === 0) return [];
    return await refreshProjectSurveyAnalysis({ db, projectId, userId });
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
    // getLanguagePreferences can persist defaults. This form snapshot is read only.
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
        questions: project.questions.map(({ definition }) => definition),
        scope: {
            kind: "activity",
            conversationSlugId,
            displayLanguage: stored.at(0)?.language ?? headerDisplayLanguage,
        },
    });
    return new Map(
        project.questions.map(({ definition, questionSlugId }) => [
            questionSlugId,
            translations.get(definition.id),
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

function statusFromQuestions(questions: QuestionProgress[]): {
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
    const pending = questions.find(
        (q) => !q.isCurrentAnswerValid && !q.isPassed,
    );
    const surveyGate: SurveyGateSummary = {
        hasSurvey: true,
        canParticipate: !pending,
        status: !pending
            ? "complete_valid"
            : questions.some((q) => q.isStale)
              ? "needs_update"
              : questions.some((q) => q.isPassed || q.isCurrentAnswerValid)
                ? "in_progress"
                : "not_started",
    };
    const routeResolution: SurveyRouteResolution = pending
        ? { kind: "question", questionSlugId: pending.questionSlugId }
        : { kind: "summary" };
    return { surveyGate, routeResolution };
}
