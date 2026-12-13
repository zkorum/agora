import { httpErrors } from "@fastify/sensible";
import { refreshProjectSurveyAnalysis } from "./projectSurveyAnalysis.js";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import {
    projectSurveyQuestionIdentityTable,
    projectSurveyRevisionTable,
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
import { requireProjectCapabilityBySlug } from "./organizationAuthorization.js";
import {
    type ProjectOwnershipDatabase,
    withProjectOwnershipTransaction,
} from "./projectOwnership.js";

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
    const revisions = projectSurveyRevisionTable;
    const latest = db
        .select({
            revision: revisions.revision,
            definition: revisions.definition,
        })
        .from(revisions)
        .where(eq(revisions.projectId, projectTable.id))
        .orderBy(desc(revisions.revision))
        .limit(1)
        .as("latest_survey");
    const projects = await db
        .select({
            projectId: projectTable.id,
            revision: latest.revision,
            definition: latest.definition,
        })
        .from(projectTable)
        // The correlated LIMIT reads one definition. Keep the project when no revision exists.
        .leftJoinLateral(latest, sql`true`)
        .where(
            and(
                eq(projectTable.slug, projectSlug),
                isNull(projectTable.deletedAt),
                isNotNull(projectTable.currentContentId),
            ),
        );
    const project = projects.at(0);
    if (!project) throw httpErrors.notFound("Project not found");
    return {
        projectId: project.projectId,
        revision: project.revision ?? 0,
        survey:
            project.definition === null
                ? undefined
                : projectSurveySchema.parse(project.definition),
    };
}

async function readRetryBaseline({
    db,
    projectId,
    revision,
}: {
    db: PostgresTransaction;
    projectId: number;
    revision: number;
}): Promise<ProjectSurvey | undefined> {
    if (revision === 0) return undefined;
    const rows = await db
        .select({
            definition: projectSurveyRevisionTable.definition,
        })
        .from(projectSurveyRevisionTable)
        .where(
            and(
                eq(projectSurveyRevisionTable.projectId, projectId),
                eq(projectSurveyRevisionTable.revision, revision),
            ),
        );
    const row = rows.at(0);
    if (!row) throw new Error("Missing project survey revision");
    return row.definition === null
        ? undefined
        : projectSurveySchema.parse(row.definition);
}

async function reserveNewQuestionIds({
    db,
    current,
    survey,
}: {
    db: PostgresTransaction;
    current: ProjectSurveyAuthoringResponse;
    survey: ProjectSurvey;
}): Promise<void> {
    const existing = new Set(current.survey?.questions.map(({ id }) => id));
    const added = survey.questions.filter(({ id }) => !existing.has(id));
    if (!added.length) return;
    const reserved = await db
        .insert(projectSurveyQuestionIdentityTable)
        .values(
            added.map(({ id }) => ({
                projectId: current.projectId,
                questionId: id,
            })),
        )
        .onConflictDoNothing({
            target: [
                projectSurveyQuestionIdentityTable.projectId,
                projectSurveyQuestionIdentityTable.questionId,
            ],
        });
    if (reserved.count !== added.length)
        throw httpErrors.badRequest(
            "Removed survey question IDs cannot be reused",
        );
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
    // Permission and definition must describe the same primary snapshot.
    return await getPrimaryDatabase(db).transaction(
        (tx) => loadEditableProjectSurvey({ db: tx, userId, projectSlug }),
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function saveProjectSurvey({
    db,
    userId,
    request,
    enqueueTranslationWork,
}: {
    db: ProjectOwnershipDatabase;
    userId: string;
    request: SaveProjectSurveyRequest;
    enqueueTranslationWork?: (workIds: number[]) => Promise<void>;
}): Promise<ProjectSurveyAuthoringResponse> {
    const { result, workIds } = await withProjectOwnershipTransaction({
        db,
        // A competing save may have committed the exact requested revision.
        // A fresh snapshot can recognize that retry or reject a different edit.
        retrySerializationFailure: true,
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
    if (enqueueTranslationWork)
        await wakeTranslationWorker({ workIds, enqueueTranslationWork });
    return result;
}

export async function readManagedProjectSurvey({
    db,
    projectId,
}: {
    db: PostgresTransaction;
    projectId: number;
}) {
    const [revisions, identities] = await Promise.all([
        db
            .select()
            .from(projectSurveyRevisionTable)
            .where(eq(projectSurveyRevisionTable.projectId, projectId))
            .orderBy(desc(projectSurveyRevisionTable.revision))
            .limit(1),
        db
            .select({
                id: projectSurveyQuestionIdentityTable.questionId,
                slugId: projectSurveyQuestionIdentityTable.slugId,
            })
            .from(projectSurveyQuestionIdentityTable)
            .where(eq(projectSurveyQuestionIdentityTable.projectId, projectId)),
    ]);
    const latest = revisions.at(0);
    const survey =
        latest?.definition == null
            ? undefined
            : projectSurveySchema.parse(latest.definition);
    const active = new Set(survey?.questions.map(({ id }) => id));
    return {
        surveyRevision: latest?.revision ?? 0,
        survey,
        surveyQuestionSlugIds: Object.fromEntries(
            identities
                .filter(({ id }) => active.has(id))
                .map(({ id, slugId }) => [id, slugId]),
        ),
    };
}

/** Call only after authorizing the project in this transaction. */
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
}): Promise<{ result: ProjectSurveyAuthoringResponse; workIds: number[] }> {
    const { projectId } = current;
    const isRetry =
        allowIdenticalRetry &&
        request.expectedRevision === current.revision - 1;
    if (!isRetry && request.expectedRevision !== current.revision) {
        throw httpErrors.conflict("Project survey changed");
    }
    // An identical retry is compared with the revision it actually edited.
    let survey: ProjectSurvey | undefined;
    if (request.survey !== null) {
        const confirmedSurvey = isRetry
            ? await readRetryBaseline({
                  db: tx,
                  projectId,
                  revision: request.expectedRevision,
              })
            : current.survey;
        try {
            survey = projectSurveySchema.parse(
                finalizeSurveyEdit({
                    confirmedSurvey,
                    survey: request.survey,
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
    // Only a permitted change may fence participant writes. Concurrent
    // definition edits are resolved by the unique revision and serializable retry.
    await tx
        .select({ id: projectTable.id })
        .from(projectTable)
        .where(eq(projectTable.id, projectId))
        .for("update");
    const revision = current.revision + 1;
    const inserted = await tx
        .insert(projectSurveyRevisionTable)
        .values({ projectId, revision, definition: survey ?? null })
        .onConflictDoNothing();
    if (inserted.count === 0)
        throw httpErrors.conflict("Project survey changed");
    let workIds: number[] = [];
    if (survey) {
        await reserveNewQuestionIds({ db: tx, current, survey });
        const scope = { db: tx, projectId };
        workIds = await scheduleProjectSurveyTranslations({
            ...scope,
            current: { revision, definition: survey },
            targetLanguageCodes: await projectSurveyTranslationTargets(scope),
            now: new Date(),
        });
    }
    await refreshProjectSurveyAnalysis({ db: tx, projectId });
    return { result: { projectId, revision, survey }, workIds };
}
