import { createHash } from "node:crypto";
import { readSurveyAdmission } from "./survey/admission.js";
import {
    questionAnswerState,
    surveyQuestionRules,
    deriveSurveyQuestionFormItem,
} from "./survey/form.js";
import { loadSurveyQuestions } from "./survey/questions.js";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    surveyConfigTable,
    surveyResponseTable,
} from "@/shared-backend/schema.js";
import type { SurveyGateStatus as InternalSurveyGateStatus } from "@/shared-backend/surveyAnalysis.js";
import {
    meetsSurveyRequirements,
    type SavedSurveyAnswer,
} from "@/shared-backend/surveyAnswer.js";
import {
    loadParticipantProjectSurvey,
    loadSurveyDefinitions,
    participantSurveyRecovery,
    participantSurveyStatus,
    type SurveyConversationLookup,
} from "./participantProjectSurvey.js";
import { loadStoredSurveyAnswers } from "./surveyAnswerOptions.js";
import type { SurveyFormSnapshot } from "@/shared/types/dto.js";

interface InternalSurveyGateSummary {
    hasSurvey: boolean;
    canParticipate: boolean;
    status: InternalSurveyGateStatus;
}

export type ActiveSurveyOptionRecord =
    ActiveSurveyQuestionRecord["options"][number];

export type ActiveSurveyConfigRecord = Awaited<
    ReturnType<typeof loadSurveyQuestions>
>;
export type ActiveSurveyQuestionRecord =
    ActiveSurveyConfigRecord["questions"][number];

export interface StoredSurveyAnswer extends SavedSurveyAnswer {
    answerId: number;
    requiresConfirmation?: boolean;
}

export interface SurveyParticipantState {
    activeSurveyConfig: ActiveSurveyConfigRecord | undefined;
    response:
        | {
              id: number;
              createdAt: Date;
              updatedAt: Date;
              completedAt: Date | null;
              withdrawnAt: Date | null;
          }
        | undefined;
    answersByQuestionId: Map<number, StoredSurveyAnswer>;
}

async function loadSurveyAnswers({
    db,
    surveyResponseId,
    participantQuestions,
}: {
    db: PostgresJsDatabase;
    surveyResponseId: number;
    participantQuestions: ActiveSurveyQuestionRecord[];
}): Promise<Map<number, StoredSurveyAnswer>> {
    const rows = await loadStoredSurveyAnswers({
        db,
        scope: { surveyResponseIds: [surveyResponseId] },
        participantQuestions,
    });
    return new Map(rows.map((answer) => [answer.surveyQuestionId, answer]));
}

export {
    surveyQuestionToConfig,
    deriveSurveyQuestionFormItem,
    validateSurveyAnswer,
} from "./survey/form.js";

export function surveyAllowsExistingParticipation(
    state: SurveyParticipantState,
) {
    return meetsSurveyRequirements({
        questions:
            state.activeSurveyConfig?.questions.map(surveyQuestionRules) ?? [],
        answersByQuestionId: state.answersByQuestionId,
        withdrawn: Boolean(state.response?.withdrawnAt),
    });
}

export function deriveSurveyGate({
    surveyState,
    participantId,
}: {
    surveyState: SurveyParticipantState;
    participantId: string | undefined;
}): InternalSurveyGateSummary {
    if (!surveyState.activeSurveyConfig?.questions.length) {
        return { hasSurvey: false, canParticipate: true, status: "no_survey" };
    }
    if (participantId === undefined) {
        return {
            hasSurvey: true,
            canParticipate: false,
            status: "not_started",
        };
    }
    if (surveyState.response?.withdrawnAt) {
        return { hasSurvey: true, canParticipate: false, status: "withdrawn" };
    }
    return deriveWalkthroughStatus({
        activity: surveyState,
        project: undefined,
    }).surveyGate;
}

export function deriveWalkthroughStatus({
    activity,
    project,
}: {
    activity: SurveyParticipantState;
    project: Awaited<ReturnType<typeof loadParticipantProjectSurvey>>;
}) {
    const config = activity.activeSurveyConfig;
    return participantSurveyStatus({
        project,
        activityQuestions:
            config?.questions.map((question) =>
                questionAnswerState({
                    question,
                    storedAnswer: activity.answersByQuestionId.get(question.id),
                }),
            ) ?? [],
    });
}

export type LatestActivitySurvey = Awaited<
    ReturnType<typeof loadSurveyDefinitions>
>["activity"];

export function activitySurveyVersion({
    conversationSlugId,
    latest,
}: {
    conversationSlugId: string;
    latest: LatestActivitySurvey;
}) {
    return createHash("sha256")
        .update(
            JSON.stringify([
                conversationSlugId,
                latest?.id,
                latest?.currentRevision,
                latest?.deletedAt !== null,
            ]),
        )
        .digest("hex");
}

export async function latestActivitySurvey({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}): Promise<LatestActivitySurvey> {
    const rows = await db
        .select({
            id: surveyConfigTable.id,
            currentRevision: surveyConfigTable.currentRevision,
            deletedAt: surveyConfigTable.deletedAt,
        })
        .from(surveyConfigTable)
        .where(eq(surveyConfigTable.conversationId, conversationId))
        .orderBy(desc(surveyConfigTable.id))
        .limit(1);
    return rows.at(0) ?? null;
}

export async function getActiveSurveyConfigRecord({
    db,
    conversationId,
    latestActivity,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    latestActivity?: LatestActivitySurvey;
}): Promise<ActiveSurveyConfigRecord | undefined> {
    if (latestActivity !== undefined)
        return latestActivity?.deletedAt === null
            ? await loadSurveyQuestions({ db, surveyConfig: latestActivity })
            : undefined;
    const surveyConfigRows = await db
        .select({
            id: surveyConfigTable.id,
            currentRevision: surveyConfigTable.currentRevision,
        })
        .from(surveyConfigTable)
        .where(
            and(
                eq(surveyConfigTable.conversationId, conversationId),
                isNull(surveyConfigTable.deletedAt),
            ),
        )
        .limit(1);

    const surveyConfig = surveyConfigRows.at(0);
    return surveyConfig
        ? await loadSurveyQuestions({ db, surveyConfig })
        : undefined;
}

export async function loadSurveyParticipantState({
    db,
    conversationId,
    participantId,
    activeSurveyConfig,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    participantId: string | undefined;
    activeSurveyConfig: ActiveSurveyConfigRecord | undefined;
}): Promise<SurveyParticipantState> {
    if (activeSurveyConfig === undefined || participantId === undefined) {
        return {
            activeSurveyConfig,
            response: undefined,
            answersByQuestionId: new Map(),
        };
    }

    const responseRows = await db
        .select({
            id: surveyResponseTable.id,
            createdAt: surveyResponseTable.createdAt,
            updatedAt: surveyResponseTable.updatedAt,
            completedAt: surveyResponseTable.completedAt,
            withdrawnAt: surveyResponseTable.withdrawnAt,
        })
        .from(surveyResponseTable)
        .where(
            and(
                eq(surveyResponseTable.conversationId, conversationId),
                eq(surveyResponseTable.participantId, participantId),
            ),
        )
        .limit(1);
    const response = responseRows.at(0);

    if (response === undefined) {
        return {
            activeSurveyConfig,
            response: undefined,
            answersByQuestionId: new Map(),
        };
    }

    return {
        activeSurveyConfig,
        response,
        answersByQuestionId: await loadSurveyAnswers({
            db,
            surveyResponseId: response.id,
            participantQuestions: activeSurveyConfig.questions,
        }),
    };
}

type WalkthroughRead = SurveyConversationLookup & {
    db: PostgresJsDatabase;
    participantId: string | undefined;
};

type ScopedRevision = Exclude<SurveyFormSnapshot["currentRevision"], number>;

export async function nextSurveyAssignmentRevision({
    db,
    previousProjectId,
    surveyRevisionOffset,
}: {
    db: PostgresTransaction;
    previousProjectId: number;
    surveyRevisionOffset: number;
}) {
    const revisions = await db
        .select({ revision: surveyConfigTable.currentRevision })
        .from(surveyConfigTable)
        .where(eq(surveyConfigTable.projectId, previousProjectId))
        .orderBy(desc(surveyConfigTable.id))
        .limit(1);
    const lastLegacyProjectRevision = revisions.at(0)?.revision ?? 0;
    return surveyRevisionOffset + lastLegacyProjectRevision + 1;
}

export function legacySurveyRevision(
    revision: SurveyFormSnapshot["currentRevision"],
) {
    if (typeof revision === "number") return revision;
    return (
        revision.assignmentRevision +
        revision.projectRevision +
        revision.activityRevision
    );
}

export async function loadWalkthrough({
    db,
    participantId,
    scopedRevision = true,
    ...lookup
}: WalkthroughRead & { scopedRevision?: boolean }) {
    const definitions = await loadSurveyDefinitions({ db, ...lookup });
    const config = definitions.activity;
    const activity = await loadSurveyParticipantState({
        db,
        conversationId: definitions.conversationId,
        participantId,
        activeSurveyConfig: await getActiveSurveyConfigRecord({
            db,
            conversationId: definitions.conversationId,
            latestActivity: config,
        }),
    });
    const project = await loadParticipantProjectSurvey({
        db,
        latest: definitions.project,
        participantId,
    });
    const revision: ScopedRevision = {
        assignmentRevision: definitions.assignmentRevision,
        projectRevision: project?.revision ?? 0,
        activityRevision: config?.currentRevision ?? 0,
    };
    const formVersion = {
        surveyConfigId: config?.id ?? 0,
        currentRevision: scopedRevision
            ? revision
            : legacySurveyRevision(revision),
    };
    const recoveryFor = (state: SurveyParticipantState) =>
        participantSurveyRecovery({
            project,
            formVersion,
            activityQuestions:
                state.activeSurveyConfig?.questions.map((question) =>
                    deriveSurveyQuestionFormItem({
                        question,
                        storedAnswer: state.answersByQuestionId.get(
                            question.id,
                        ),
                    }),
                ) ?? [],
        });
    return { activity, project, revision, formVersion, recoveryFor };
}

export async function getSurveyParticipationStatus({
    db,
    ...input
}: WalkthroughRead) {
    const primary = getPrimaryDatabase(db);
    async function read(reader: PostgresJsDatabase) {
        return await readSurveyAdmission({ db: reader, ...input });
    }
    return "rollback" in primary
        ? await read(primary)
        : await primary.transaction(read, {
              isolationLevel: "repeatable read",
              accessMode: "read only",
          });
}
