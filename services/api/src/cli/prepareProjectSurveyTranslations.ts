import { parseArgs } from "node:util";
import { and, asc, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { config, log, server } from "../app.js";
import { logApiError } from "../logging/privacy.js";
import {
    projectSurveyTranslationTargets,
    scheduleProjectSurveyTranslations,
} from "../service/contentTranslation.js";
import {
    createManagedPostgresDatabase,
    getPrimaryDatabase,
} from "../shared-backend/db.js";
import {
    projectTable as project,
    projectSurveyRevisionTable as survey,
} from "../shared-backend/schema.js";

async function prepare() {
    const { values } = parseArgs({
        options: { apply: { type: "boolean", default: false } },
    });
    const database = await createManagedPostgresDatabase({ config, log });
    const db = getPrimaryDatabase(database.db);
    try {
        let after = 0;
        let eligible = 0;
        let scheduled = 0;
        for (;;) {
            const batch = await db.transaction(
                async (tx) => {
                    // Filter only after finding the latest revision: a null definition
                    // retires a survey and must not expose the preceding revision.
                    const latest = tx
                        .select({
                            revision: survey.revision,
                            definition: survey.definition,
                        })
                        .from(survey)
                        .where(eq(survey.projectId, project.id))
                        .orderBy(desc(survey.revision))
                        .limit(1)
                        .as("latest_survey");
                    const rows = await tx
                        .select({
                            projectId: project.id,
                            revision: latest.revision,
                            definition: latest.definition,
                        })
                        .from(project)
                        .innerJoinLateral(latest, sql`true`)
                        .where(
                            and(
                                gt(project.id, after),
                                isNull(project.deletedAt),
                                isNotNull(project.currentContentId),
                                isNotNull(latest.definition),
                            ),
                        )
                        .orderBy(asc(project.id))
                        .limit(25);
                    for (const { projectId, revision, definition } of rows) {
                        if (!definition) continue;
                        const scope = { db: tx, projectId };
                        const targetLanguageCodes =
                            await projectSurveyTranslationTargets(scope);
                        if (!targetLanguageCodes.length) continue;
                        eligible++;
                        if (!values.apply) continue;
                        const ids = await scheduleProjectSurveyTranslations({
                            ...scope,
                            current: { revision, definition },
                            targetLanguageCodes,
                            now: new Date(),
                        });
                        scheduled += ids.length;
                    }
                    return rows.at(-1)?.projectId;
                },
                {
                    isolationLevel: "repeatable read",
                    accessMode: values.apply ? "read write" : "read only",
                },
            );
            if (batch === undefined) break;
            after = batch;
        }
        log.info(
            { count: eligible },
            "Projects eligible for survey translation",
        );
        if (values.apply)
            log.info(
                { count: scheduled },
                "Project survey translation jobs added",
            );
    } finally {
        await database.close();
    }
}

try {
    await prepare();
} catch (error) {
    logApiError({
        logger: log,
        level: "error",
        event: { event: "application_error" },
        error,
    });
    process.exitCode = 1;
} finally {
    await server.close();
}
