import { httpErrors } from "@fastify/sensible";
import { publishProjectQuestions } from "./survey/definition.js";
import {
    lockProjectSurveyActivities,
    refreshProjectSurveyAnalysis,
    wakeProjectSurveyAnalysis,
    type ProjectSurveyRefreshes,
} from "./projectSurveyAnalysis.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { and, eq, isNotNull, isNull, inArray, sql } from "drizzle-orm";
import { readProjectSurveyConfig } from "./survey/questions.js";
import {
    conversationExportDisclosureTable,
    conversationTable,
    projectTable,
} from "@/shared-backend/schema.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    finalizeSurveyEdit,
    projectSurveySchema,
    type ProjectSurvey,
    sameSurvey,
    SurveyPrivacyProtectionError,
} from "@/shared/projectSurvey.js";
import type {
    ProjectSurveyAuthoringResponse,
    SaveProjectSurveyRequest,
} from "@/shared/types/dto.js";
import { isSiteOrgAdminAccount } from "./authUtil.js";
import {
    projectSurveyTranslationTargets,
    scheduleProjectSurveyTranslations,
} from "./contentTranslation.js";
import { wakeTranslationWorker } from "./translationWakeup.js";
import { queueProjectSurveyUpdatedEvents } from "./realtimeEventOutbox.js";
import { requireProjectCapabilityBySlug } from "./organizationAuthorization.js";
import {
    type ProjectOwnershipDatabase,
    isProjectWriteConflict,
    lockActor,
    lockProject,
    withProjectOwnershipTransaction,
} from "./projectOwnership.js";

export async function withProjectSettingsWrite<T>({
    db,
    userId,
    surveyOwner,
    operation,
}: {
    db: ProjectOwnershipDatabase;
    userId: string;
    surveyOwner: { projectSlugId: string } | { projectId: number } | undefined;
    operation: (tx: PostgresTransaction) => Promise<T>;
}): Promise<T> {
    if (!surveyOwner)
        return await withProjectOwnershipTransaction({ db, operation });
    try {
        return await getPrimaryDatabase(db).transaction(
            async (tx) => {
                await lockActor({ db: tx, userId });
                const owners = await tx
                    .select({ projectId: projectTable.id })
                    .from(projectTable)
                    .where(
                        and(
                            "projectId" in surveyOwner
                                ? eq(projectTable.id, surveyOwner.projectId)
                                : eq(
                                      projectTable.slugId,
                                      surveyOwner.projectSlugId,
                                  ),
                            isNull(projectTable.deletedAt),
                        ),
                    );
                const owner = owners.at(0);
                if (!owner) throw httpErrors.conflict("Project changed");
                const { project } = await lockProject({
                    db: tx,
                    projectId: owner.projectId,
                    organizationIds: [],
                });
                if (!project) throw httpErrors.conflict("Project changed");
                return await operation(tx);
            },
            { isolationLevel: "read committed" },
        );
    } catch (error) {
        if (isProjectWriteConflict(error))
            throw httpErrors.conflict("Project changed");
        throw error;
    }
}

async function loadEditableProjectSurvey({
    db,
    userId,
    projectSlug,
}: {
    db: PostgresTransaction;
    userId: string;
    projectSlug: string;
}): Promise<ProjectSurveyAuthoringResponse> {
    if (!(await isSiteOrgAdminAccount({ db, userId }))) {
        await requireProjectCapabilityBySlug({
            db,
            userId,
            projectSlug,
            capability: "project_update",
        });
    }
    const projects = await db
        .select({
            projectId: projectTable.id,
        })
        .from(projectTable)
        .where(
            and(
                eq(projectTable.slug, projectSlug),
                isNull(projectTable.deletedAt),
                isNotNull(projectTable.currentContentId),
            ),
        );
    const project = projects.at(0);
    if (!project) throw httpErrors.notFound("Project not found");
    const { surveyRevision, survey } = await readProjectSurveyConfig({
        db,
        ...project,
    });
    return { ...project, revision: surveyRevision, survey };
}
export async function fetchProjectSurvey({
    db,
    userId,
    projectSlug,
}: {
    db: ProjectOwnershipDatabase;
    userId: string;
    projectSlug: string;
}): Promise<ProjectSurveyAuthoringResponse> {
    return await getPrimaryDatabase(db).transaction(
        (tx) => loadEditableProjectSurvey({ db: tx, userId, projectSlug }),
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function saveProjectSurvey({
    db,
    valkey,
    userId,
    request,
    enqueueTranslationWork,
}: {
    db: ProjectOwnershipDatabase;
    valkey?: Valkey;
    userId: string;
    request: SaveProjectSurveyRequest;
    enqueueTranslationWork?: (workIds: number[]) => Promise<void>;
}): Promise<ProjectSurveyAuthoringResponse> {
    const { result, workIds, refreshes } = await withProjectSettingsWrite({
        db,
        userId,
        surveyOwner: { projectId: request.projectId },
        operation: async (tx) => {
            const current = await loadEditableProjectSurvey({
                db: tx,
                userId,
                projectSlug: request.projectSlug,
            });
            const { projectId } = current;
            if (projectId !== request.projectId)
                throw httpErrors.conflict("Project changed");
            return await saveProjectSurveyInTransaction({
                db: tx,
                current,
                request,
                allowIdenticalRetry: true,
            });
        },
    });
    await wakeProjectSurveyAnalysis({ valkey, refreshes });
    if (enqueueTranslationWork)
        await wakeTranslationWorker({ workIds, enqueueTranslationWork });
    return result;
}

export async function saveProjectSurveyInTransaction({
    db: tx,
    current,
    request,
    allowIdenticalRetry = false,
}: {
    db: PostgresTransaction;
    current: ProjectSurveyAuthoringResponse;
    request: Pick<SaveProjectSurveyRequest, "expectedRevision" | "survey">;
    allowIdenticalRetry?: boolean;
}): Promise<{
    result: ProjectSurveyAuthoringResponse;
    workIds: number[];
    refreshes?: ProjectSurveyRefreshes;
}> {
    const { projectId } = current;
    const isRetry =
        allowIdenticalRetry &&
        request.expectedRevision === current.revision - 1;
    if (!isRetry && request.expectedRevision !== current.revision) {
        throw httpErrors.conflict("Project survey changed");
    }
    let survey: ProjectSurvey | undefined;
    if (request.survey !== null) {
        try {
            survey = projectSurveySchema.parse(
                finalizeSurveyEdit({
                    confirmedSurvey: current.survey,
                    survey: request.survey,
                    saved: true,
                }),
            );
        } catch (error) {
            if (!(error instanceof SurveyPrivacyProtectionError)) throw error;
            if (isRetry) throw httpErrors.conflict("Project survey changed");
            throw httpErrors.badRequest(error.message);
        }
    }
    if (sameSurvey({ previous: current.survey, survey }))
        return { result: current, workIds: [] };
    if (isRetry) throw httpErrors.conflict("Project survey changed");
    const targets = await lockProjectSurveyActivities({ db: tx, projectId });
    const revision = current.revision + 1;
    const now = new Date();
    await publishProjectQuestions({
        db: tx,
        projectId,
        revision,
        survey: request.survey ?? undefined,
        now,
    });
    const activities = tx
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                eq(conversationTable.conversationType, "polis"),
                isNull(conversationTable.deletedAt),
            ),
        );
    await tx
        .update(conversationExportDisclosureTable)
        .set({
            revision: sql`${conversationExportDisclosureTable.revision} + 1`,
        })
        .where(
            inArray(
                conversationExportDisclosureTable.conversationId,
                activities,
            ),
        );
    let workIds: number[] = [];
    if (survey) {
        const scope = { db: tx, projectId };
        workIds = await scheduleProjectSurveyTranslations({
            ...scope,
            targetLanguageCodes: await projectSurveyTranslationTargets(scope),
            now,
        });
    }
    const refreshes = await refreshProjectSurveyAnalysis(targets);
    await queueProjectSurveyUpdatedEvents({ db: tx, projectId });
    return { result: { projectId, revision, survey }, workIds, refreshes };
}
