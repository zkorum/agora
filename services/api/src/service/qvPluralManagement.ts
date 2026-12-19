import { createHash } from "node:crypto";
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
    polisConversationConfigTable,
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
import { getOpinionGroupAnalysisSelection } from "./opinionGroupAnalysis.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { loadSurveyDefinitions } from "./participantProjectSurvey.js";
import { recordPublishedActivitySave } from "./publishedMappingSetup.js";
import {
    closeConversationInTransaction,
    finishConversationClose,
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

async function lockMappingSources({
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
    const { project } = await loadSurveyDefinitions({ db, conversationId });
    const activity = await getActiveSurveyConfigRecord({ db, conversationId });
    const mappings = await db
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

    const linked = mappings.find(({ linkedId }) => linkedId !== null);
    const linkedActivity =
        linked &&
        (await getActiveSurveyConfigRecord({ db, conversationId: linked.id }));
    // All candidates have the same owning project and edit capability as the
    // authorized QV. Confirm each selected slug again before actually closing.
    const mappingDetails = (mapping: (typeof mappings)[number]) => ({
        conversationSlugId: mapping.slugId,
        title: mapping.title,
        canClose: !mapping.isClosed,
    });
    const catalogue: CatalogueEntry[] = [
        ...(project?.definition
            ? project.definition.questions
                  .filter(({ multiple }) => !multiple)
                  .map((question) => ({
                      source: {
                          kind: "project_question" as const,
                          questionId: question.id,
                      },
                      label: question.prompt,
                      question: {
                          semanticVersion: question.semanticVersion ?? 1,
                          revision: project.revision,
                          options: question.options.map(({ label }) => label),
                      },
                      columns: {
                          projectId,
                          projectQuestionId: question.id,
                          semanticVersion: question.semanticVersion ?? 1,
                      },
                  }))
            : []),
        ...[
            {
                kind: "activity_question" as const,
                survey: activity,
                mapping: undefined,
            },
            {
                kind: "linked_mapping_question" as const,
                survey: linkedActivity,
                mapping: linked && mappingDetails(linked),
            },
        ].flatMap(({ kind, survey, mapping }) =>
            !survey
                ? []
                : survey.questions
                      .filter(
                          ({ constraints }) =>
                              constraints.minSelections === 1 &&
                              constraints.maxSelections === 1,
                      )
                      .map((question) => ({
                          source: {
                              kind,
                              questionSlugId: question.slugId,
                          },
                          label: question.questionText,
                          mapping,
                          question: {
                              semanticVersion: question.currentSemanticVersion,
                              revision: survey.currentRevision,
                              options: question.options.map(
                                  ({ optionText }) => optionText,
                              ),
                          },
                          columns: {
                              activityQuestionId: question.id,
                              semanticVersion: question.currentSemanticVersion,
                          },
                      })),
        ),
        ...mappings.map((mapping) => ({
            source: {
                kind: "mapping" as const,
                conversationSlugId: mapping.slugId,
            },
            label: mapping.title,
            mapping: mappingDetails(mapping),
            columns: { projectId, mappingConversationId: mapping.id },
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
                mappings,
                projectSurvey: project?.sourceVersion,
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

    const mappingIds = [
        ...new Set(
            configuration.rows.flatMap(({ mappingConversationId }) =>
                mappingConversationId === null ? [] : [mappingConversationId],
            ),
        ),
    ];
    if (mappingIds.length === 0) return inserted;
    const mappings = await db
        .select({
            id: conversationTable.id,
            slugId: conversationTable.slugId,
            revision:
                polisConversationConfigTable.facilitatorPreferenceRevision,
        })
        .from(conversationTable)
        .innerJoin(
            polisConversationConfigTable,
            eq(
                polisConversationConfigTable.id,
                conversationTable.polisConfigId,
            ),
        )
        .where(
            and(
                inArray(conversationTable.id, mappingIds),
                eq(conversationTable.projectId, projectId),
                readableAnalysisConversationCondition(db),
            ),
        )
        .orderBy(asc(conversationTable.id))
        .for("share", { of: conversationTable });
    for (const mapping of mappings) {
        const selected = await getOpinionGroupAnalysisSelection({
            db,
            conversationSlugId: mapping.slugId,
            analysisView: "facilitator_preference",
        });
        const viewSnapshotId =
            selected.conversationViewSnapshot?.conversationViewSnapshotId;
        if (viewSnapshotId === undefined) continue;
        const pin = qvPluralMappingInputTable;
        const frozen =
            capture.inputMode === "closing"
                ? (
                      await db
                          .select({ candidateId: pin.candidateId })
                          .from(pin)
                          .innerJoin(batch, eq(batch.id, pin.batchId))
                          .where(
                              and(
                                  eq(batch.closeId, closeId),
                                  eq(batch.snapshotId, capture.snapshotId),
                                  eq(batch.inputMode, "closing"),
                                  eq(batch.status, "ready"),
                                  eq(pin.mappingConversationId, mapping.id),
                                  eq(pin.viewSnapshotId, viewSnapshotId),
                                  isNotNull(pin.candidateId),
                              ),
                          )
                          .orderBy(asc(batch.id))
                          .limit(1)
                  ).at(0)
                : undefined;
        await db.insert(qvPluralMappingInputTable).values({
            batchId: inserted.id,
            mappingConversationId: mapping.id,
            viewSnapshotId,
            candidateId: frozen?.candidateId ?? selected.candidate?.candidateId,
            checkedPreferenceRevision: mapping.revision,
        });
    }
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
        | { kind: "save"; request: Save; voteBuffer?: VoteBuffer }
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
        if (action.kind === "save") {
            // Project survey writers lock the project before touching activities.
            await tx
                .select({ id: projectTable.id })
                .from(projectTable)
                .innerJoin(
                    conversationTable,
                    eq(projectTable.id, conversationTable.projectId),
                )
                .where(eq(conversationTable.slugId, conversationSlugId))
                .for("share", { of: projectTable });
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
        if (action.kind === "submit") await authorize();
        const scope = { db: tx, ...target };
        let current = await loadConfiguration(scope);
        if (action.kind === "save") {
            await lockMappingSources({
                ...scope,
                current,
                request: action.request,
            });
            await authorize();
        }
        let { catalogue, sourceVersion } = await loadSources(scope);
        const closures: Parameters<
            typeof finishConversationClose
        >[0]["transitioned"][] = [];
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
                    const inserted = await tx
                        .insert(prioritizationRankingOptionTable)
                        .values({
                            id: choice.optionId,
                            conversationId: target.conversationId,
                            rankingRule: "qv_cocm_v1",
                        })
                        .onConflictDoNothing();
                    if (!inserted.count)
                        throw httpErrors.conflict(
                            "Ranking option already used",
                        );
                    await tx
                        .insert(prioritizationRankingSourceTable)
                        .values(sources);
                }
                for (const source of sources) {
                    const mapping = resolvePin(source)?.mapping;
                    if (mapping?.canClose)
                        eligible.add(mapping.conversationSlugId);
                }
                const key = sources.map(sourceIdentity).sort().join(",");
                if (sourceSets.has(key))
                    throw httpErrors.badRequest("Duplicate ranking source set");
                sourceSets.add(key);
                await tx.insert(prioritizationRankingChoiceTable).values({
                    conversationId: target.conversationId,
                    optionId: choice.optionId,
                    label: choice.label,
                    position,
                    revision,
                });
            }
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
                closures.push(closed);
            }
            await recordPublishedActivitySave({
                db: tx,
                userId,
                conversationId: target.conversationId,
                saveId: request.saveId,
            });
            if (closures.length)
                ({ catalogue, sourceVersion } = await loadSources(scope));
            current = await loadConfiguration(scope);
        }

        const capture = await loadPluralCapture(scope);
        const canSubmit = Boolean(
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
        const configuration: Configuration = {
            revision: current.config?.revision ?? 0,
            sourceVersion,
            closedMappingSlugIds:
                action.kind === "save"
                    ? closures.map(
                          ({ conversationSlugId }) => conversationSlugId,
                      )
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
        };
        return { configuration, closures };
    });
    // A single buffer flush drains all closed Mappings after commit.
    const closed = result.closures.at(0);
    if (closed && action.kind === "save")
        await finishConversationClose({
            transitioned: closed,
            voteBuffer: action.voteBuffer,
            valkey: undefined,
        });
    return result.configuration;
}
