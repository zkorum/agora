import { createHash } from "node:crypto";
import { isSingleChoice } from "@/shared/surveyChoice.js";
import { httpErrors } from "@fastify/sensible";
import {
    and,
    asc,
    desc,
    eq,
    inArray,
    isNotNull,
    isNull,
    or,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationContentTable,
    conversationLinkTable,
    conversationTable,
    prioritizationRankingChoiceTable,
    prioritizationRankingConfigTable,
    prioritizationRankingOptionTable,
    prioritizationRankingSourceTable,
    projectTable,
    qvPluralBatchTable,
    qvPluralMappingInputTable,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import { useCommonPost } from "./common.js";
import { getPolisRankingInputs } from "./opinionGroupAnalysis.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { loadSurveyDefinitions } from "./participantProjectSurvey.js";
import { recordPublishedActivitySave } from "./publishedMappingSetup.js";
import {
    closeConversationInTransaction,
    tryFlushVotes,
} from "./post.js";
import { servedQvCaptureQuery } from "./qvQueries.js";
import { getActiveSurveyConfigRecord } from "./surveyParticipation.js";
import type { VoteBuffer } from "./voteBuffer.js";

type Source = z.infer<typeof Dto.qvPluralSource>;
type Configuration = z.infer<typeof Dto.qvPluralConfiguration>;
type SourceRow = typeof prioritizationRankingSourceTable.$inferInsert;
type Save = z.infer<typeof Dto.saveQvPluralConfiguration>;
type Submit = z.infer<typeof Dto.submitQvPluralCalculation>;
type AvailableSource = Configuration["availableSources"][number];
type CatalogueEntry = AvailableSource & {
    columns: Pick<
        SourceRow,
        | "projectId"
        | "projectQuestionId"
        | "activityQuestionId"
        | "mappingConversationId"
        | "semanticVersion"
    >;
};

const sourceKey = (source: Source) => {
    switch (source.kind) {
        case "mapping":
            return `m:${source.conversationSlugId}`;
        case "activity_question":
        case "linked_mapping_question":
            return `${source.kind}:${source.questionSlugId}`;
        case "project_question":
            return `p:${source.questionId}`;
    }
};

async function lockPolisSources({
    db,
    conversationId,
    projectId,
    current,
    request,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    projectId: number;
    current: Awaited<ReturnType<typeof loadConfiguration>>;
    request: Save;
}) {
    const links = await db
        .select({ id: conversationLinkTable.sourceConversationId })
        .from(conversationLinkTable)
        .where(eq(conversationLinkTable.targetConversationId, conversationId))
        .for("share");
    const ids = current.rows.flatMap(({ mappingConversationId }) =>
        mappingConversationId === null ? [] : [mappingConversationId],
    );
    const linkedId = links.at(0)?.id;
    if (linkedId != null) ids.push(linkedId);
    const slugs = request.choices.flatMap((choice) =>
        choice.kind === "existing"
            ? []
            : choice.sources.flatMap((source) =>
                  source.kind === "mapping" ? [source.conversationSlugId] : [],
              ),
    );
    // Activity survey edits and lifecycle transitions serialize on their owner.
    // Lock in a stable order before re-reading the catalog, including retained pins.
    await db
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                eq(conversationTable.conversationType, "polis"),
                or(
                    inArray(conversationTable.id, ids),
                    inArray(conversationTable.slugId, slugs),
                ),
            ),
        )
        .orderBy(asc(conversationTable.id))
        .for("no key update");
}

async function loadSources({
    db,
    conversationId,
    projectId,
    epoch,
    isClosed,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    projectId: number;
    epoch: string;
    isClosed: boolean;
}) {
    const { project, activity: latestActivity } = await loadSurveyDefinitions({
        db,
        conversationId,
    });
    const activity = await getActiveSurveyConfigRecord({
        db,
        conversationId,
        latestActivity,
    });
    const polisConversations = await db
        .select({
            id: conversationTable.id,
            slugId: conversationTable.slugId,
            title: conversationContentTable.title,
            contentId: conversationContentTable.id,
            linkedId: conversationLinkTable.sourceConversationId,
            isClosed: conversationTable.isClosed,
            epoch: conversationTable.voteBufferEpoch,
            defaultLive: conversationTable.defaultClosedAnalysisUsesLiveInputs,
        })
        .from(conversationTable)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .leftJoin(
            conversationLinkTable,
            and(
                eq(conversationLinkTable.targetConversationId, conversationId),
                eq(
                    conversationLinkTable.sourceConversationId,
                    conversationTable.id,
                ),
                eq(conversationLinkTable.sourceTypeAtPublish, "polis"),
            ),
        )
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                eq(conversationTable.conversationType, "polis"),
                readableAnalysisConversationCondition(db),
            ),
        )
        .orderBy(
            asc(conversationContentTable.title),
            asc(conversationTable.id),
        );

    const linked = polisConversations.find(({ linkedId }) => linkedId !== null);
    const linkedActivity =
        linked &&
        (await getActiveSurveyConfigRecord({ db, conversationId: linked.id }));
    const polisDetails = (polis: (typeof polisConversations)[number]) => ({
        conversationSlugId: polis.slugId,
        title: polis.title,
        canClose: !polis.isClosed,
    });
    const catalogue: CatalogueEntry[] = [
        ...[
            {
                kind: "project_question" as const,
                survey: project?.config,
                polis: undefined,
            },
            {
                kind: "activity_question" as const,
                survey: activity,
                polis: undefined,
            },
            {
                kind: "linked_mapping_question" as const,
                survey: linkedActivity,
                polis: linked && polisDetails(linked),
            },
        ].flatMap(({ kind, survey, polis }) =>
            !survey
                ? []
                : survey.questions
                      .filter(
                          ({ constraints }) =>
                              !constraints.geography &&
                              isSingleChoice(constraints),
                      )
                      .map(
                          (question): CatalogueEntry => ({
                              source:
                                  kind === "project_question"
                                      ? { kind, questionId: question.slugId }
                                      : {
                                            kind,
                                            questionSlugId: question.slugId,
                                        },
                              label: question.questionText,
                              mapping: polis,
                              question: {
                                  semanticVersion:
                                      question.currentSemanticVersion,
                                  revision: survey.currentRevision,
                                  options: question.options.map(
                                      ({ optionText }) => optionText,
                                  ),
                              },
                              columns: {
                                  ...(kind === "project_question"
                                      ? {
                                            projectId,
                                            projectQuestionId: question.slugId,
                                        }
                                      : { activityQuestionId: question.id }),
                                  semanticVersion:
                                      question.currentSemanticVersion,
                              },
                          }),
                      ),
        ),
        ...polisConversations.map((polis) => ({
            source: {
                kind: "mapping" as const,
                conversationSlugId: polis.slugId,
            },
            label: polis.title,
            mapping: polisDetails(polis),
            columns: { projectId, mappingConversationId: polis.id },
        })),
    ];
    // A close/reopen rotates the epoch even when the status and title match.
    // Keep internal keys and lifecycle tokens out of the public review DTO.
    const sourceVersion = createHash("sha256")
        .update(
            JSON.stringify({
                conversationId,
                projectId,
                epoch,
                isClosed,
                mappings: polisConversations,
                projectSurvey: project?.revision,
                activity,
                linkedActivity,
            }),
        )
        .digest("hex");
    return { catalogue, sourceVersion };
}

async function loadConfiguration({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    const config = (
        await db
            .select()
            .from(prioritizationRankingConfigTable)
            .where(
                eq(
                    prioritizationRankingConfigTable.conversationId,
                    conversationId,
                ),
            )
            .orderBy(desc(prioritizationRankingConfigTable.revision))
            .limit(1)
    ).at(0);
    const choice = prioritizationRankingChoiceTable;
    const sources = prioritizationRankingSourceTable;
    const choices = config
        ? await db
              .select()
              .from(choice)
              .where(
                  and(
                      eq(choice.conversationId, conversationId),
                      eq(choice.revision, config.revision),
                  ),
              )
              .orderBy(asc(choice.position))
        : [];
    const rows = choices.length
        ? await db
              .select()
              .from(sources)
              .where(
                  inArray(
                      sources.optionId,
                      choices.map(({ optionId }) => optionId),
                  ),
              )
              .orderBy(asc(sources.position))
        : [];
    const byOption = new Map(
        choices.map(({ optionId }) => [
            optionId,
            rows.filter((row) => row.optionId === optionId),
        ]),
    );
    return { config, choices, byOption, rows };
}

function sourceIdentity(
    columns: Pick<
        SourceRow,
        "projectQuestionId" | "activityQuestionId" | "mappingConversationId"
    >,
) {
    return columns.projectQuestionId != null
        ? `p:${columns.projectQuestionId}`
        : columns.activityQuestionId != null
          ? `a:${String(columns.activityQuestionId)}`
          : `m:${String(columns.mappingConversationId)}`;
}

function availablePins(catalogue: CatalogueEntry[]) {
    const entries = new Map(
        catalogue.map((entry) => [sourceIdentity(entry.columns), entry]),
    );
    return (row: SourceRow) => {
        const entry = entries.get(sourceIdentity(row));
        return entry &&
            entry.columns.semanticVersion === (row.semanticVersion ?? undefined)
            ? entry
            : undefined;
    };
}

async function loadPluralCapture(scope: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    const capture = (await servedQvCaptureQuery(scope)).at(0);
    if (capture?.closeId == null || capture.mode === null) return undefined;
    return {
        closeId: capture.closeId,
        snapshotId: capture.snapshotId,
        inputMode: capture.mode,
        // A Live refresh can advance the revision without changing the mode.
        isRequested:
            capture.mode === capture.requestedMode &&
            capture.servedRevision === capture.requestedRevision,
    };
}

async function queueCalculation({
    db,
    conversationId,
    projectId,
    configuration,
    capture,
    latest,
    request,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    projectId: number;
    configuration: Awaited<ReturnType<typeof loadConfiguration>>;
    capture: Awaited<ReturnType<typeof loadPluralCapture>>;
    latest: { requestId: string; status: string } | undefined;
    request: Submit;
}) {
    const batch = qvPluralBatchTable;
    if (
        configuration.config?.revision !== request.expectedRevision ||
        !configuration.config.enabled ||
        configuration.choices.length === 0
    )
        throw httpErrors.conflict("Ranking configuration changed");
    if (!capture?.isRequested)
        throw httpErrors.conflict(
            "Wait for the requested tally before calculating rankings",
        );
    const closeId = capture.closeId;
    // Only the latest request for this exact capture can confirm a retry.
    // The unique request ID rejects reuse across captures, modes or revisions.
    if (latest?.requestId === request.requestId) return latest;
    if (latest?.status === "queued")
        throw httpErrors.conflict("A calculation is already queued");
    const inserted = (
        await db
            .insert(batch)
            .values({
                requestId: request.requestId,
                conversationId,
                configRevision: request.expectedRevision,
                closeId,
                snapshotId: capture.snapshotId,
                inputMode: capture.inputMode,
            })
            .onConflictDoNothing({ target: batch.requestId })
            .returning({
                id: batch.id,
                requestId: batch.requestId,
                status: batch.status,
            })
    ).at(0);
    if (inserted === undefined)
        throw httpErrors.conflict("Calculation request already used");

    const polisConversationIds = [
        ...new Set(
            configuration.rows.flatMap(({ mappingConversationId }) =>
                mappingConversationId === null ? [] : [mappingConversationId],
            ),
        ),
    ];
    if (polisConversationIds.length === 0) return inserted;
    const locked = await db
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .where(
            and(
                inArray(conversationTable.id, polisConversationIds),
                eq(conversationTable.conversationType, "polis"),
                eq(conversationTable.projectId, projectId),
                readableAnalysisConversationCondition(db),
            ),
        )
        .orderBy(asc(conversationTable.id))
        .for("share", { of: conversationTable });
    const inputs = await getPolisRankingInputs({
        db,
        conversationIds: locked.map(({ id }) => id),
    });
    if (!inputs.size) return inserted;
    const pin = qvPluralMappingInputTable;
    if (capture.inputMode === "closing") {
        const frozen = await db
            .selectDistinctOn([pin.mappingConversationId, pin.viewSnapshotId], {
                polisConversationId: pin.mappingConversationId,
                viewSnapshotId: pin.viewSnapshotId,
                candidateId: pin.candidateId,
            })
            .from(pin)
            .innerJoin(batch, eq(batch.id, pin.batchId))
            .where(
                and(
                    eq(batch.closeId, closeId),
                    eq(batch.snapshotId, capture.snapshotId),
                    eq(batch.inputMode, "closing"),
                    eq(batch.status, "ready"),
                    inArray(
                        pin.viewSnapshotId,
                        Array.from(
                            inputs.values(),
                            (input) => input.viewSnapshotId,
                        ),
                    ),
                    isNotNull(pin.candidateId),
                ),
            )
            .orderBy(
                pin.mappingConversationId,
                pin.viewSnapshotId,
                asc(batch.id),
            );
        for (const row of frozen) {
            const input = inputs.get(row.polisConversationId);
            if (
                input?.viewSnapshotId === row.viewSnapshotId &&
                row.candidateId !== null
            )
                input.candidateId = row.candidateId;
        }
    }
    await db.insert(pin).values(
        Array.from(inputs, ([mappingConversationId, input]) => ({
            batchId: inserted.id,
            mappingConversationId,
            ...input,
        })),
    );
    return inserted;
}

export async function manageQvPlural({
    db,
    userId,
    conversationSlugId,
    action,
}: {
    db: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
    action:
        | { kind: "read" }
        | { kind: "save"; request: Save; voteBuffer: VoteBuffer }
        | { kind: "submit"; request: Submit };
}): Promise<Configuration> {
    const result = await getPrimaryDatabase(db).transaction(async (tx) => {
        const authorize = async () => {
            await requireConversationCapabilityBySlug({
                db: tx,
                conversationSlugId,
                userId,
                capability: "conversation_edit",
            });
        };
        await authorize();
        let lockedProjectId;
        if (action.kind === "save") {
            const projects = await tx
                .select({ id: projectTable.id })
                .from(projectTable)
                .innerJoin(
                    conversationTable,
                    eq(projectTable.id, conversationTable.projectId),
                )
                .where(eq(conversationTable.slugId, conversationSlugId))
                .for("share", { of: projectTable });
            lockedProjectId = projects.at(0)?.id;
        }
        const query = tx
            .select({
                conversationId: conversationTable.id,
                projectId: conversationTable.projectId,
                epoch: conversationTable.voteBufferEpoch,
                isClosed: conversationTable.isClosed,
            })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                and(
                    eq(projectTable.id, conversationTable.projectId),
                    isNull(projectTable.deletedAt),
                ),
            )
            .where(
                and(
                    eq(conversationTable.slugId, conversationSlugId),
                    eq(conversationTable.prioritizationType, "qv"),
                    readableAnalysisConversationCondition(tx),
                ),
            );
        const target = (
            await (action.kind === "read"
                ? query
                : query.for("no key update", { of: conversationTable }))
        ).at(0);
        if (target === undefined) throw httpErrors.notFound();
        if (action.kind === "save" && lockedProjectId !== target.projectId)
            throw httpErrors.conflict("Activity project changed");
        if (action.kind === "submit") await authorize();
        const locked = await useCommonPost().isConversationIdLocked({
            db: tx,
            conversationId: target.conversationId,
        });
        if (action.kind !== "read" && locked) throw httpErrors.forbidden();
        const scope = { db: tx, ...target };
        let current = await loadConfiguration(scope);
        if (action.kind === "save") {
            await lockPolisSources({
                ...scope,
                current,
                request: action.request,
            });
            await authorize();
        }
        let { catalogue, sourceVersion } = await loadSources(scope);
        if (action.kind === "save") {
            const { request } = action;
            const revision = (current.config?.revision ?? 0) + 1;
            if (request.expectedRevision !== revision - 1)
                throw httpErrors.conflict("Ranking configuration changed");
            if (request.expectedSourceVersion !== sourceVersion)
                throw httpErrors.conflict("Ranking sources changed");
            const confirmed = new Set(request.closeMappingSlugIds);
            if (
                confirmed.size !== request.closeMappingSlugIds.length ||
                (!request.enabled && confirmed.size > 0)
            )
                throw httpErrors.badRequest("Invalid Mapping selection");
            const ids = new Set(
                request.choices.map(({ optionId }) => optionId),
            );
            if (
                ids.size !== request.choices.length ||
                (request.defaultOptionId && !ids.has(request.defaultOptionId))
            )
                throw httpErrors.badRequest(
                    "Invalid ranking options or default",
                );
            const bySourceKey = new Map(
                catalogue.map((entry) => [sourceKey(entry.source), entry]),
            );
            const resolvePin = availablePins(catalogue);
            const eligible = new Set<string>();
            const sourceSets = new Set<string>();
            const newOptions: (typeof prioritizationRankingOptionTable.$inferInsert)[] =
                [];
            const newSources: SourceRow[] = [];
            const choices: (typeof prioritizationRankingChoiceTable.$inferInsert)[] =
                [];
            for (const [position, choice] of request.choices.entries()) {
                let sources: SourceRow[];
                if (choice.kind === "existing") {
                    const existing = current.byOption.get(choice.optionId);
                    if (!existing)
                        throw httpErrors.badRequest(
                            "Ranking option unavailable",
                        );
                    sources = existing;
                } else {
                    if (current.byOption.has(choice.optionId))
                        throw httpErrors.badRequest(
                            "Ranking option already exists",
                        );
                    sources = choice.sources.map((source, position) => {
                        const selected = bySourceKey.get(sourceKey(source));
                        if (!selected)
                            throw httpErrors.badRequest(
                                "Ranking source unavailable",
                            );
                        return {
                            ...selected.columns,
                            conversationId: target.conversationId,
                            optionId: choice.optionId,
                            position,
                        };
                    });
                    if (
                        new Set(sources.map(sourceIdentity)).size !==
                        sources.length
                    )
                        throw httpErrors.badRequest("Duplicate ranking source");
                    newOptions.push({
                        id: choice.optionId,
                        conversationId: target.conversationId,
                        rankingRule: "qv_cocm_v1",
                    });
                    newSources.push(...sources);
                }
                for (const source of sources) {
                    const polis = resolvePin(source)?.mapping;
                    if (polis?.canClose) eligible.add(polis.conversationSlugId);
                }
                const key = sources.map(sourceIdentity).sort().join(",");
                if (sourceSets.has(key))
                    throw httpErrors.badRequest("Duplicate ranking source set");
                sourceSets.add(key);
                choices.push({
                    conversationId: target.conversationId,
                    optionId: choice.optionId,
                    label: choice.label,
                    position,
                    revision,
                });
            }
            if (newOptions.length) {
                const inserted = await tx
                    .insert(prioritizationRankingOptionTable)
                    .values(newOptions)
                    .onConflictDoNothing();
                if (inserted.count !== newOptions.length)
                    throw httpErrors.conflict("Ranking option already used");
                await tx
                    .insert(prioritizationRankingSourceTable)
                    .values(newSources);
            }
            if (choices.length)
                await tx
                    .insert(prioritizationRankingChoiceTable)
                    .values(choices);
            await tx.insert(prioritizationRankingConfigTable).values({
                conversationId: target.conversationId,
                revision,
                enabled: request.enabled,
                defaultOptionId: request.defaultOptionId,
            });
            for (const slug of confirmed) {
                if (!eligible.has(slug))
                    throw httpErrors.conflict(
                        "Mapping is not an open selected source",
                    );
                await requireConversationCapabilityBySlug({
                    db: tx,
                    userId,
                    conversationSlugId: slug,
                    capability: "conversation_edit",
                });
                const closed = await closeConversationInTransaction({
                    tx,
                    conversationSlugId: slug,
                });
                if (
                    !closed.transitioned ||
                    closed.presentation.conversationType !== "polis"
                )
                    throw httpErrors.conflict("Mapping changed");
            }
            await recordPublishedActivitySave({
                db: tx,
                userId,
                conversationId: target.conversationId,
                saveId: request.saveId,
            });
            if (confirmed.size)
                ({ catalogue, sourceVersion } = await loadSources(scope));
            current = await loadConfiguration(scope);
        }

        const capture = await loadPluralCapture(scope);
        const canSubmit = Boolean(
            !locked &&
            current.config?.enabled &&
            current.choices.length &&
            capture?.isRequested,
        );
        const batch = qvPluralBatchTable;
        let latest =
            current.config && capture
                ? (
                      await tx
                          .select({
                              requestId: batch.requestId,
                              status: batch.status,
                          })
                          .from(batch)
                          .where(
                              and(
                                  eq(batch.closeId, capture.closeId),
                                  eq(batch.inputMode, capture.inputMode),
                                  eq(batch.snapshotId, capture.snapshotId),
                                  eq(
                                      batch.configRevision,
                                      current.config.revision,
                                  ),
                              ),
                          )
                          .orderBy(desc(batch.id))
                          .limit(1)
                  ).at(0)
                : undefined;
        if (action.kind === "submit") {
            latest = await queueCalculation({
                ...scope,
                configuration: current,
                capture,
                latest,
                request: action.request,
            });
        }
        const resolvePin = availablePins(catalogue);
        const status = latest?.status;
        return {
            revision: current.config?.revision ?? 0,
            sourceVersion,
            closedMappingSlugIds:
                action.kind === "save"
                    ? action.request.closeMappingSlugIds
                    : undefined,
            enabled: current.config?.enabled ?? true,
            defaultOptionId: current.config?.defaultOptionId ?? undefined,
            choices: current.choices.map(({ optionId, label }) => ({
                optionId,
                label,
                sources: (current.byOption.get(optionId) ?? []).map(
                    (source) =>
                        resolvePin(source)?.source ?? {
                            kind: "unavailable" as const,
                        },
                ),
            })),
            availableSources: catalogue.map(
                ({ source, label, mapping, question }) => ({
                    source,
                    label,
                    mapping,
                    question,
                }),
            ),
            canSubmit,
            latestRequestId: latest?.requestId,
            batchStatus:
                status === "queued" ||
                status === "ready" ||
                status === "superseded" ||
                status === "failed"
                    ? status
                    : undefined,
        } satisfies Configuration;
    });
    if (action.kind === "save" && action.request.closeMappingSlugIds.length)
        await tryFlushVotes({ voteBuffer: action.voteBuffer });
    return result;
}
