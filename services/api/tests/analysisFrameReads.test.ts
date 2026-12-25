import { randomUUID } from "node:crypto";
import { Decoder, GlideClient, Script } from "@valkey/valkey-glide";
import { and, eq, inArray, sql } from "drizzle-orm";
import { withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { GenericContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
    fetchAnalysisFrameGroupsByFrameKey,
    fetchAnalysisFrameGroupLabelsByFrameKey,
    fetchAnalysisFrameManifestByConversationSlugId,
    fetchCommentStatsByConversationSlugId,
} from "../src/service/comment.js";
import { fetchConversationAnalysisUpdatedEventForLatestViewSnapshot } from "../src/service/realtimeEventOutbox.js";
import { requirePublicCommunityResults } from "../src/service/communityResultsVisibility.js";
import { fetchAnalysisCheckpointsByConversationSlugId } from "../src/service/conversationViewSnapshot.js";
import {
    getDescriptionTextsByGroupId,
    getPolisRankingInputs,
} from "../src/service/opinionGroupAnalysis.js";
import {
    readLinkedMappingCatalogue,
    readLinkedMappingOpinions,
} from "../src/service/linkedMappingOpinions.js";
import {
    readMappingReport,
    readMappingReportLabels,
    requestMappingGroupDescriptions,
} from "../src/service/mappingReport.js";
import * as schema from "../src/shared-backend/schema.js";
import { Dto, type AnalysisFrameKey } from "../src/shared/types/dto.js";
import { anonymousDeviceStatus } from "../src/service/authUtil.js";
import { createContentTranslationAvailabilityService } from "../src/service/contentTranslationAvailability.js";
import { createReaderTranslationService } from "../src/service/readerTranslation.js";
import {
    CONTENT_TRANSLATION_USER_RATE_LIMIT_SCRIPT,
    ENQUEUE_CONTENT_TRANSLATION_WORK_SCRIPT,
} from "../src/shared-backend/contentTranslationQueue.js";
import { VALKEY_QUEUE_KEYS } from "../src/shared-backend/valkeyQueues.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";
import {
    englishPreferences,
    seedAnalysisFrame,
    seedOpinion,
} from "./fixtures/analysisSnapshot.js";
function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing test fixture row");
    return row;
}

describe("published analysis frame reads", () => {
    const pg = createTestPostgres();
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    let replicaClient: postgres.Sql | undefined;
    let replicaDb: PostgresJsDatabase;

    beforeAll(async () => {
        const { client: sqlClient, connection } = await pg.start();
        client = sqlClient;
        db = drizzle({ client });
        await client.unsafe(readDbFixtureSql("analysis-frame-reads.sql"));
        await client.unsafe('CREATE DATABASE "agora_replica"');
        replicaClient = postgres({ ...connection, database: "agora_replica" });
        replicaDb = drizzle({ client: replicaClient });
        await replicaClient.unsafe(
            readDbFixtureSql("analysis-frame-reads.sql"),
        );
    }, 120_000);
    afterAll(async () => {
        await replicaClient?.end({ timeout: 5 });
        await pg.stop();
    });

    function measuredReads() {
        const statements: string[] = [];
        return {
            statements,
            measuredDb: drizzle({
                client,
                logger: {
                    logQuery(query) {
                        statements.push(query);
                    },
                },
            }),
        };
    }

    it("loads localized descriptions in one query with admin and English fallback", async () => {
        const [system, fallback, admin] = await db
            .insert(schema.opinionGroupDescriptionTable)
            .values(
                ["System", "Fallback", "Admin"].map((label) => ({
                    locale: "en" as const,
                    label,
                    summary: `${label} summary`,
                })),
            )
            .returning();
        await db.insert(schema.opinionGroupDescriptionTranslationTable).values([
            {
                descriptionId: system.id,
                locale: "fr",
                label: "Système",
                summary: "Résumé système",
            },
            {
                descriptionId: fallback.id,
                locale: "es",
                label: "Español",
                summary: "Resumen",
            },
        ]);
        const { statements, measuredDb } = measuredReads();
        const descriptions = await getDescriptionTextsByGroupId({
            db: measuredDb,
            groups: [
                {
                    groupId: 1,
                    systemDescriptionId: system.id,
                    adminDescriptionId: null,
                },
                {
                    groupId: 2,
                    systemDescriptionId: fallback.id,
                    adminDescriptionId: null,
                },
                {
                    groupId: 3,
                    systemDescriptionId: system.id,
                    adminDescriptionId: admin.id,
                },
                {
                    groupId: 4,
                    systemDescriptionId: null,
                    adminDescriptionId: null,
                },
            ],
            displayLanguage: "fr",
            includeSystemDescriptions: true,
        });
        expect(descriptions.get(1)).toEqual({
            label: "Système",
            summary: "Résumé système",
        });
        expect(descriptions.get(2)).toEqual({
            label: "Fallback",
            summary: "Fallback summary",
        });
        expect(descriptions.get(3)).toEqual({
            label: "Admin",
            summary: "Admin summary",
        });
        expect(descriptions.get(4)).toEqual({
            label: undefined,
            summary: undefined,
        });
        expect(statements).toHaveLength(1);
    });

    it("does not query descriptions when system labels are disabled and no admin label exists", async () => {
        const { statements, measuredDb } = measuredReads();
        const descriptions = await getDescriptionTextsByGroupId({
            db: measuredDb,
            groups: [
                {
                    groupId: 1,
                    systemDescriptionId: 123456,
                    adminDescriptionId: null,
                },
            ],
            displayLanguage: "fr",
            includeSystemDescriptions: false,
        });
        expect(descriptions.get(1)).toEqual({
            label: undefined,
            summary: undefined,
        });
        expect(statements).toEqual([]);
    });

    async function publishedFrame(opinionCount = 0) {
        const slug = randomUUID().slice(0, 8);
        const { config, candidate, input, view, viewValues, snapshot } =
            await seedAnalysisFrame({
                db,
                slug,
                matrix: {
                    inputHash: slug,
                    opinionCount,
                    voteCount: 0,
                    payload: "",
                },
            });
        const lineageIds: number[] = [];
        const descriptionIds: number[] = [];
        for (const key of ["0", "1"]) {
            const [description] = await db
                .insert(schema.opinionGroupDescriptionTable)
                .values({
                    locale: "en",
                    label: `Group ${key}`,
                    summary: "Published group description",
                })
                .returning();
            descriptionIds.push(description.id);
            const [lineage] = await db
                .insert(schema.opinionGroupLineageTable)
                .values({
                    scopeId: candidate.scopeId,
                    systemDescriptionId: description.id,
                })
                .returning();
            lineageIds.push(lineage.id);
            await db.insert(schema.opinionGroupTable).values({
                candidateId: candidate.id,
                lineageId: lineage.id,
                scopeId: candidate.scopeId,
                externalId: Number(key),
                key,
                numUsers: 1,
            });
        }
        return {
            inputSnapshotId: input.id,
            conversationSlugId: slug,
            polisConfigId: config.id,
            lineageIds,
            descriptionIds,
            frameKey: {
                mode: "live",
                conversationViewSnapshotId: view.id,
                analysisSnapshotId: snapshot.id,
                candidateId: candidate.id,
            } satisfies AnalysisFrameKey,
            viewValues,
        };
    }

    it("keeps each ranking source paired with its served view and eligible group set", async () => {
        const ready = await publishedFrame();
        const unscored = await publishedFrame();
        const pending = await publishedFrame();
        const assessment = schema.opinionGroupCandidateAssessmentTable;
        await db
            .update(assessment)
            .set({ selectionScore: null })
            .where(eq(assessment.candidateId, unscored.frameKey.candidateId));
        const view = schema.conversationViewSnapshotTable;
        await db
            .update(view)
            .set({ activatedAt: null })
            .where(eq(view.id, pending.frameKey.conversationViewSnapshotId));

        const { statements, measuredDb } = measuredReads();
        const inputs = await getPolisRankingInputs({
            db: measuredDb,
            conversationIds: [pending, unscored, ready].map(
                (frame) => frame.viewValues.conversationId,
            ),
        });
        expect(inputs.get(ready.viewValues.conversationId)).toEqual({
            viewSnapshotId: ready.frameKey.conversationViewSnapshotId,
            candidateId: ready.frameKey.candidateId,
            checkedPreferenceRevision: 0,
        });
        expect(inputs.get(unscored.viewValues.conversationId)).toEqual({
            viewSnapshotId: unscored.frameKey.conversationViewSnapshotId,
            candidateId: undefined,
            checkedPreferenceRevision: 0,
        });
        expect(inputs.has(pending.viewValues.conversationId)).toBe(false);
        expect(statements.length).toBeLessThanOrEqual(2);
    });

    it("rechecks public report access on the primary after reopening", async () => {
        const { conversationSlugId } = await publishedFrame();
        const scope = {
            db: withReplicas(db, [replicaDb]),
            conversationSlugId,
        };
        const activity = eq(
            schema.conversationTable.slugId,
            conversationSlugId,
        );
        await expect(
            requirePublicCommunityResults(scope),
        ).resolves.toBeUndefined();

        await db
            .update(schema.conversationTable)
            .set({ communityResultsVisibility: "while_closed", isClosed: true })
            .where(activity);
        await expect(
            requirePublicCommunityResults(scope),
        ).resolves.toBeUndefined();

        await db
            .update(schema.conversationTable)
            .set({ isClosed: false })
            .where(activity);
        await expect(
            requirePublicCommunityResults(scope),
        ).rejects.toMatchObject({
            statusCode: 403,
        });
    });

    it("shows overall votes without a grouping and removes deleted live statements", async () => {
        const slug = randomUUID().slice(0, 7);
        const { conversation, content, snapshot, result, view } =
            await seedAnalysisFrame({
                db,
                slug,
                matrix: {
                    inputHash: slug,
                    opinionCount: 2,
                    voteCount: 2,
                    payload: "",
                },
            });
        await db
            .update(schema.analysisSnapshotResultTable)
            .set({
                outcome: "insufficient_data",
                outcomeReason: "not_enough_clusterable_participants",
            })
            .where(eq(schema.analysisSnapshotResultTable.id, result.id));
        const authorId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: authorId, username: `author_${slug}` });
        for (const localOpinionIndex of [0, 1]) {
            const opinion = await seedOpinion({
                db,
                conversationId: conversation.id,
                conversationContentId: content.id,
                authorId,
                slugId: `${slug}${String(localOpinionIndex)}`,
                content: localOpinionIndex ? "Unvoted" : "Trail",
            });
            await db.insert(schema.analysisSnapshotOpinionTable).values({
                analysisSnapshotId: snapshot.id,
                opinionId: opinion.opinionId,
                opinionContentId: opinion.opinionContentId,
                localOpinionIndex,
                numAgrees: localOpinionIndex ? 0 : 1,
                numPasses: localOpinionIndex ? 0 : 1,
            });
        }
        const read = async () =>
            Dto.mappingReportResponse.parse(
                await readMappingReport({
                    db,
                    conversationSlugId: slug,
                    displayLanguage: "en",
                    resolveDisplayContentPreferences: englishPreferences,
                    audience: { kind: "participant", userId: authorId },
                }),
            );
        const report = await read();
        expect(report).not.toHaveProperty("frame");
        expect(report).toMatchObject({
            kind: "report",
            hasSurvey: false,
            hasUnansweredOpinions: true,
            opinions: [
                {
                    content: { html: "Unvoted" },
                    votes: { numAgrees: 0, numPasses: 0 },
                },
                {
                    content: { html: "Trail" },
                    votes: { numAgrees: 1, numPasses: 1 },
                },
            ],
        });
        await db
            .update(schema.opinionTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.opinionTable.slugId, `${slug}0`));
        expect(await read()).toMatchObject({
            opinions: [{ content: { html: "Unvoted" } }],
        });
        // Without an activated analysis, only the current visible text is safe.
        await db
            .update(schema.conversationViewSnapshotTable)
            .set({ activatedAt: null })
            .where(eq(schema.conversationViewSnapshotTable.id, view.id));
        const initial = await read();
        expect(initial).toMatchObject({
            opinions: [{ content: { html: "Unvoted" } }],
        });
        if (initial.kind !== "report")
            throw new Error("Missing initial report");
        expect(initial.opinions?.at(0)).not.toHaveProperty("votes");
        await db
            .update(schema.conversationTable)
            .set({ communityResultsVisibility: "while_closed" })
            .where(eq(schema.conversationTable.id, conversation.id));
        expect(await read()).toEqual({
            kind: "restricted",
            reason: "while_closed",
        });
    });

    it("preserves the report's rankings and cutoff across 3,000 statements and subsequent edits", async () => {
        const size = 3002;
        const { conversationSlugId, frameKey, viewValues } =
            await publishedFrame(size);
        const { conversationId, conversationContentId } = viewValues;
        const opinions = await db
            .insert(schema.opinionTable)
            .values(
                Array.from({ length: size }, (_, index) => ({
                    conversationId,
                    isSeed: true,
                    slugId: `seed${String(index).padStart(4, "0")}`,
                })),
            )
            .returning({
                id: schema.opinionTable.id,
                slug: schema.opinionTable.slugId,
            });
        const versions = await db
            .insert(schema.opinionContentTable)
            .values(
                opinions.map(({ id, slug }) => ({
                    opinionId: id,
                    conversationContentId,
                    content: slug,
                })),
            )
            .returning({
                id: schema.opinionContentTable.id,
                opinionId: schema.opinionContentTable.opinionId,
            });
        await db
            .update(schema.opinionTable)
            .set({ currentContentId: schema.opinionContentTable.id })
            .from(schema.opinionContentTable)
            .where(
                and(
                    eq(
                        schema.opinionTable.id,
                        schema.opinionContentTable.opinionId,
                    ),
                    eq(schema.opinionTable.conversationId, conversationId),
                ),
            );
        const snapshot = await db
            .insert(schema.analysisSnapshotOpinionTable)
            .values(
                versions.map(({ id, opinionId }, index) => ({
                    analysisSnapshotId: frameKey.analysisSnapshotId,
                    opinionId,
                    opinionContentId: id,
                    localOpinionIndex: index,
                    numAgrees: index === 0 ? 0 : index === 1 ? 1 : 2,
                })),
            )
            .returning({
                id: schema.analysisSnapshotOpinionTable.id,
                index: schema.analysisSnapshotOpinionTable.localOpinionIndex,
            });
        // The unvoted statement isn't in the matrix. A stronger raw consensus
        // with just one vote ranks below a slightly weaker one with two votes.
        await db.insert(schema.opinionGroupCandidateOpinionMetricsTable).values(
            snapshot
                .filter((row) => row.index > 0)
                .map(({ id, index }) => ({
                    candidateId: frameKey.candidateId,
                    analysisSnapshotOpinionId: id,
                    groupAwareConsensusAgree: index === 1 ? 0.9 : 0.85,
                    divisiveness: index === 1 ? 0.1 : index === 2 ? 0.3 : 0,
                })),
        );
        const report = Dto.mappingReportResponse.parse(
            await readMappingReport({
                db,
                conversationSlugId,
                displayLanguage: "en",
                resolveDisplayContentPreferences: englishPreferences,
                audience: { kind: "participant" },
            }),
        );
        if (report.kind !== "report" || !report.frame)
            throw new Error("Missing Mapping frame");
        expect(report.opinions).toHaveLength(size);
        const { approved, rejected, divisive } = report.frame.outcomes;
        expect(approved.qualifiedOpinionIds).toHaveLength(3001);
        expect(approved.qualifiedOpinionIds.at(-1)).toBe("seed0001");
        expect(rejected.lowerRankedOpinionIds).toHaveLength(3001);
        expect(divisive).toEqual({
            qualifiedOpinionIds: ["seed0002"],
            lowerRankedOpinionIds: ["seed0001"],
        });
        const picker = await db.transaction((tx) =>
            readLinkedMappingCatalogue({ tx, conversationId }),
        );
        if (picker.kind !== "ranked")
            throw new Error("Missing picker rankings");
        expect(picker.opinions).toHaveLength(size);
        expect(picker.outcomes).toEqual(report.frame.outcomes);

        const mostDivisive = opinions[2];
        const [edit] = await db
            .insert(schema.opinionContentTable)
            .values({
                opinionId: mostDivisive.id,
                conversationContentId,
                content: "New wording",
            })
            .returning();
        await db
            .update(schema.opinionTable)
            .set({ currentContentId: edit.id })
            .where(eq(schema.opinionTable.id, mostDivisive.id));
        const afterEdit = await db.transaction((tx) =>
            readLinkedMappingCatalogue({ tx, conversationId }),
        );
        if (afterEdit.kind !== "ranked")
            throw new Error("Missing picker rankings");
        expect(
            afterEdit.opinions.find(
                (row) => row.opinionSlugId === mostDivisive.slug,
            ),
        ).toMatchObject({ content: "New wording", voteCount: null });
        expect(afterEdit.outcomes.divisive).toEqual({
            qualifiedOpinionIds: [],
            lowerRankedOpinionIds: divisive.lowerRankedOpinionIds,
        });
    });

    it("serves the retained Mapping frame only to the allowed audience", async () => {
        const { conversationSlugId, frameKey, viewValues, polisConfigId } =
            await publishedFrame(1);
        const authorId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: authorId, username: "hiker" });
        const opinion = await seedOpinion({
            db,
            conversationId: viewValues.conversationId,
            conversationContentId: viewValues.conversationContentId,
            authorId,
            slugId: "unranked",
            content: "New trail",
        });
        await db.insert(schema.analysisSnapshotOpinionTable).values({
            analysisSnapshotId: frameKey.analysisSnapshotId,
            opinionId: opinion.opinionId,
            opinionContentId: opinion.opinionContentId,
            localOpinionIndex: 0,
        });
        await db
            .insert(schema.conversationViewSnapshotCheckpointReasonTable)
            .values({
                conversationViewSnapshotId: frameKey.conversationViewSnapshotId,
                conversationId: viewValues.conversationId,
                opinionGroupSpecId: viewValues.opinionGroupSpecId,
                reason: "first_displayable_analysis",
            });
        const scope = {
            db,
            conversationSlugId,
            displayLanguage: "en",
            resolveDisplayContentPreferences: englishPreferences,
        } satisfies Omit<Parameters<typeof readMappingReport>[0], "audience">;
        const audience = { kind: "participant" } as const;
        const config = schema.polisConversationConfigTable;
        await db
            .update(config)
            .set({ preferredOpinionGroupCount: 3 })
            .where(eq(config.id, polisConfigId));
        const assessment = schema.opinionGroupCandidateAssessmentTable;
        await db
            .update(assessment)
            .set({ silhouetteScore: -0.25 })
            .where(eq(assessment.candidateId, frameKey.candidateId));
        const report = await readMappingReport({ ...scope, audience });
        expect(Dto.mappingReportResponse.parse(report)).toMatchObject({
            kind: "report",
            counters: { participantCount: 2 },
            opinions: [
                { content: { html: "New trail" }, votes: { numAgrees: 0 } },
            ],
            frame: { groups: { "0": { numUsers: 1 }, "1": { numUsers: 1 } } },
        });
        if (report.kind !== "report" || !report.frame)
            throw new Error("Missing Mapping report");
        expect(report.analysisView.options).toEqual(
            expect.arrayContaining([
                {
                    view: "facilitator_preference",
                    status: "available",
                    groupCount: null,
                },
                { view: "auto", status: "recommended", groupCount: 2 },
                {
                    view: "2",
                    status: "discouraged",
                    scores: { overall: 90, clarity: 38, balance: null },
                },
                { view: "3", status: "unavailable" },
            ]),
        );
        const paused = {
            db,
            conversationSlugId,
            audience,
            displayLanguage: "en",
            descriptionCursor: report.frame.descriptionCursor,
        };
        const { checkpointSlugId } = first(report.checkpoints);
        await db
            .update(schema.opinionTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.opinionTable.id, opinion.opinionId));
        await db.insert(schema.conversationViewSnapshotTable).values({
            ...viewValues,
            participantCount: 3,
            totalParticipantCount: 3,
        });
        await expect(
            fetchAnalysisFrameGroupLabelsByFrameKey({
                db,
                conversationSlugId,
                frameKey,
            }),
        ).resolves.toMatchObject({ frameKey, labels: report.frame.labels });
        const checkpoint = await readMappingReport({
            ...scope,
            audience,
            checkpointSlugId,
        });
        expect(checkpoint).toMatchObject({
            counters: { participantCount: 2 },
            opinions: [
                {
                    content: {
                        status: "redacted",
                        reason: "statement_deleted",
                    },
                },
            ],
        });
        if (checkpoint.kind !== "report" || !checkpoint.frame)
            throw new Error("Missing Mapping checkpoint");
        expect(checkpoint.frame.descriptionCursor).not.toBe(
            paused.descriptionCursor,
        );
        await expect(
            readMappingReportLabels({
                ...paused,
                descriptionCursor: checkpoint.frame.descriptionCursor,
            }),
        ).resolves.toMatchObject({ labels: checkpoint.frame.labels });
        await expect(readMappingReportLabels(paused)).resolves.toMatchObject({
            labels: report.frame.labels,
        });
        const changed = paused.descriptionCursor.endsWith("a") ? "b" : "a";
        await expect(
            readMappingReportLabels({
                ...paused,
                descriptionCursor:
                    paused.descriptionCursor.slice(0, -1) + changed,
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        const other = await publishedFrame();
        await expect(
            readMappingReportLabels({
                ...paused,
                conversationSlugId: other.conversationSlugId,
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        await db
            .update(schema.conversationTable)
            .set({ communityResultsVisibility: "facilitators_only" })
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        await expect(
            readMappingReport({ ...scope, audience, checkpointSlugId }),
        ).resolves.toEqual({
            kind: "restricted",
            reason: "facilitators_only",
        });
        await expect(readMappingReportLabels(paused)).rejects.toMatchObject({
            statusCode: 403,
        });
        await expect(
            requestMappingGroupDescriptions({
                db,
                audience,
                displayLanguage: "fr",
                request: {
                    audience: audience.kind,
                    conversationSlugId,
                    descriptionCursor: paused.descriptionCursor,
                },
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        expect(await localeRequests(frameKey.candidateId)).toEqual([]);
    });

    it("does not offer a historical three-group variant with only two populated groups", async () => {
        const { conversationSlugId, viewValues } = await publishedFrame();
        await db
            .update(schema.opinionGroupVariantTable)
            .set({ groupCount: 3 })
            .where(
                eq(
                    schema.opinionGroupVariantTable.opinionGroupSpecId,
                    viewValues.opinionGroupSpecId,
                ),
            );
        const manifest = await fetchAnalysisFrameManifestByConversationSlugId({
            db,
            conversationSlugId,
        });
        expect(manifest.frameKey).toBeUndefined();
        expect(manifest.analysisViewResolution.resolvedGroupCount).toBeNull();
    });

    it("serves only complete close publications and keeps exact keys and the original checkpoint readable", async () => {
        const frame = await publishedFrame();
        const { conversationId, opinionGroupSpecId } = frame.viewValues;
        const closeEpoch = randomUUID();
        const finalizedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
        const originalViewId = frame.frameKey.conversationViewSnapshotId;
        await db
            .update(schema.conversationTable)
            .set({
                isClosed: true,
                voteBufferDrained: true,
                voteBufferEpoch: closeEpoch,
                closingTargetRevision: 1,
                closedFinalizedAt: finalizedAt,
            })
            .where(eq(schema.conversationTable.id, conversationId));
        await db
            .update(schema.conversationViewSnapshotTable)
            .set({ isClosed: true })
            .where(eq(schema.conversationViewSnapshotTable.id, originalViewId));
        await db
            .insert(schema.conversationViewSnapshotCheckpointReasonTable)
            .values({
                conversationId,
                opinionGroupSpecId,
                conversationViewSnapshotId: originalViewId,
                reason: "conversation_closed",
            });
        const [close] = await db
            .insert(schema.conversationAnalysisCloseTable)
            .values({
                conversationId,
                closeEpoch,
                finalizedAt,
                sourceRevision: 1,
            })
            .returning();
        await db.insert(schema.polisAnalysisCloseTable).values({
            closeId: close.id,
            conversationId,
            opinionGroupSpecId,
            originalViewSnapshotId: originalViewId,
        });
        // Keep the candidate fixed; this fixture isolates view admission. The
        // worker integration tests cover the generation's numerical capture.
        const stage = async (dataGeneration: number, participantCount = 2) => {
            await db.insert(schema.polisAnalysisCloseGenerationTable).values({
                closeId: close.id,
                conversationId,
                dataGeneration,
                inputSnapshotId: frame.inputSnapshotId,
            });
            const [view] = await db
                .insert(schema.conversationViewSnapshotTable)
                .values({
                    ...frame.viewValues,
                    isClosed: true,
                    participantCount,
                    activatedAt: null,
                    closeReplacementGeneration: dataGeneration,
                })
                .returning();
            return { ...frame.frameKey, conversationViewSnapshotId: view.id };
        };
        const publish = async (dataGeneration: number) => {
            const generation = schema.polisAnalysisCloseGenerationTable;
            await db
                .update(generation)
                .set({ publishedAt: finalizedAt })
                .where(
                    and(
                        eq(generation.conversationId, conversationId),
                        eq(generation.dataGeneration, dataGeneration),
                    ),
                );
        };
        const read = {
            db: withReplicas(db, [replicaDb]),
            conversationSlugId: frame.conversationSlugId,
        };
        const expectPublishedCounts = async (
            conversationViewSnapshotId: number,
        ) => {
            const stats = await fetchCommentStatsByConversationSlugId(read);
            expect(stats.conversationViewSnapshotId).toBe(
                conversationViewSnapshotId,
            );
            expect(
                await fetchConversationAnalysisUpdatedEventForLatestViewSnapshot(
                    read,
                ),
            ).toMatchObject(stats);
        };
        const replacement = await stage(2);
        await expectPublishedCounts(originalViewId);
        const initial = Dto.analysisFrameManifest.parse(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        );
        expect(initial).toMatchObject({
            frameKey: frame.frameKey,
            closingResultStatus: "ready",
        });
        await expect(
            fetchAnalysisFrameGroupLabelsByFrameKey({
                ...read,
                frameKey: replacement,
            }),
        ).rejects.toThrow("not available");
        await publish(2);
        const closeTable = schema.conversationAnalysisCloseTable;
        await db
            .update(closeTable)
            .set({
                minimumClosingResultRevision: 2,
                servedResultRevision: 2,
            })
            .where(eq(closeTable.id, close.id));
        await db
            .update(closeTable)
            .set({
                minimumClosingResultRevision: 3,
            })
            .where(eq(closeTable.id, close.id));
        expect(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        ).toMatchObject({
            frameKey: replacement,
            closingResultStatus: "pending",
        });
        const inputs = await getPolisRankingInputs({
            db,
            conversationIds: [conversationId],
        });
        expect(inputs.get(conversationId)).toEqual({
            viewSnapshotId: replacement.conversationViewSnapshotId,
            candidateId: replacement.candidateId,
            checkedPreferenceRevision: 0,
        });
        await db.insert(schema.analysisWorkStateTable).values({
            conversationId,
            opinionGroupSpecId,
            nonRetryableGeneration: 3,
            nonRetryableAnalysisEngineEpoch: 1,
            usesClosingInputs: true,
        });
        expect(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        ).toMatchObject({
            frameKey: replacement,
            closingResultStatus: "failed",
        });
        const [liveView] = await db
            .insert(schema.conversationViewSnapshotTable)
            .values({ ...frame.viewValues, isClosed: true })
            .returning();
        const newer = {
            ...frame.frameKey,
            conversationViewSnapshotId: liveView.id,
        };
        expect(
            (await fetchAnalysisFrameManifestByConversationSlugId(read))
                .frameKey,
        ).toEqual(replacement);
        await expectPublishedCounts(replacement.conversationViewSnapshotId);
        expect(
            (
                await fetchAnalysisFrameGroupLabelsByFrameKey({
                    ...read,
                    frameKey: replacement,
                })
            ).frameKey,
        ).toEqual(replacement);
        const closingLink = {
            ...read,
            checkpointViewSnapshotId: originalViewId,
        };
        const historical =
            await fetchAnalysisFrameManifestByConversationSlugId(closingLink);
        const lastClosingFrame = await stage(4, 1);
        await db
            .update(closeTable)
            .set({ minimumClosingResultRevision: 4 })
            .where(eq(closeTable.id, close.id));
        expect(
            await fetchAnalysisCheckpointsByConversationSlugId(read),
        ).toMatchObject([
            { conversationViewSnapshotId: originalViewId, participantCount: 2 },
        ]);
        await publish(4);
        await db
            .update(closeTable)
            .set({ servedResultRevision: 4 })
            .where(eq(closeTable.id, close.id));
        expect(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        ).toMatchObject({
            frameKey: lastClosingFrame,
            closingResultStatus: "ready",
        });
        const closingFrame = {
            ...lastClosingFrame,
            mode: "checkpoint",
        } satisfies AnalysisFrameKey;
        expect(historical.frameKey).toEqual({
            ...replacement,
            mode: "checkpoint",
        });
        expect(historical.closingResultStatus).toBeUndefined();
        expect(
            (await fetchAnalysisFrameManifestByConversationSlugId(closingLink))
                .frameKey,
        ).toEqual(closingFrame);
        await expect(
            fetchAnalysisFrameGroupLabelsByFrameKey({
                ...read,
                frameKey: closingFrame,
            }),
        ).resolves.toMatchObject({ frameKey: closingFrame });
        expect(
            (
                await fetchAnalysisFrameManifestByConversationSlugId({
                    ...read,
                    checkpointViewSnapshotId:
                        replacement.conversationViewSnapshotId,
                })
            ).frameKey,
        ).toBeUndefined();
        const publishedCheckpoint = {
            conversationViewSnapshotId: originalViewId,
            participantCount: 1,
            totalParticipantCount: 2,
            reasons: [{ reason: "conversation_closed" }],
        };
        expect(
            await fetchAnalysisCheckpointsByConversationSlugId(read),
        ).toMatchObject([publishedCheckpoint]);

        await stage(5);
        await db
            .update(schema.conversationTable)
            .set({
                isClosed: false,
                voteBufferEpoch: randomUUID(),
                closingTargetRevision: null,
                closedFinalizedAt: null,
            })
            .where(eq(schema.conversationTable.id, conversationId));
        const reopened =
            await fetchAnalysisFrameManifestByConversationSlugId(read);
        expect(reopened.frameKey).toEqual(newer);
        expect(reopened.closingResultStatus).toBeUndefined();
        expect(
            (await fetchAnalysisFrameManifestByConversationSlugId(closingLink))
                .frameKey,
        ).toEqual(closingFrame);
        expect(
            await fetchAnalysisCheckpointsByConversationSlugId(read),
        ).toMatchObject([publishedCheckpoint]);
        expect(
            (
                await fetchAnalysisFrameGroupLabelsByFrameKey({
                    ...read,
                    frameKey: newer,
                })
            ).frameKey,
        ).toEqual(newer);
    });

    it("pages copyable Mapping opinions by raw agreement on their current wording", async () => {
        type Page = Awaited<ReturnType<typeof readLinkedMappingOpinions>>;
        const sources = new Map<string, Page["opinions"][number]>();
        const {
            frameKey,
            viewValues: { conversationId, conversationContentId },
        } = await publishedFrame();
        for (const [index, [text, agreement]] of (
            [
                ["Low", 0.4],
                ["Tie A", 0.8],
                ["Tie B", 0.8],
                ["Highest", 0.95],
                ["Old wording", 1],
                ["New", null],
                ["Moved", 1],
            ] as const
        ).entries()) {
            const [opinion] = await db
                .insert(schema.opinionTable)
                .values({
                    conversationId,
                    isSeed: true,
                    slugId: randomUUID().slice(0, 8),
                })
                .returning();
            const version = {
                opinionId: opinion.id,
                conversationContentId,
                content: text,
            };
            const [original] = await db
                .insert(schema.opinionContentTable)
                .values(version)
                .returning();
            if (agreement !== null) {
                const [frozen] = await db
                    .insert(schema.analysisSnapshotOpinionTable)
                    .values({
                        analysisSnapshotId: frameKey.analysisSnapshotId,
                        opinionId: opinion.id,
                        opinionContentId: original.id,
                        localOpinionIndex: index,
                        numAgrees: text === "Highest" ? 1 : 100,
                    })
                    .returning();
                await db
                    .insert(schema.opinionGroupCandidateOpinionMetricsTable)
                    .values({
                        candidateId: frameKey.candidateId,
                        analysisSnapshotOpinionId: frozen.id,
                        groupAwareConsensusAgree: agreement,
                    });
            }
            const current =
                text === "Old wording"
                    ? first(
                          await db
                              .insert(schema.opinionContentTable)
                              .values({ ...version, content: "Edited" })
                              .returning(),
                      )
                    : original;
            sources.set(current.content, {
                opinionSlugId: opinion.slugId,
                sourceVersion: current.publicId,
                content: current.content,
            });
            await db
                .update(schema.opinionTable)
                .set({ currentContentId: current.id })
                .where(eq(schema.opinionTable.id, opinion.id));
            if (text === "Moved")
                await db.insert(schema.opinionModerationTable).values({
                    opinionId: opinion.id,
                    moderationAction: "move",
                    moderationReason: "spam",
                });
        }
        const read = (after?: Page["next"]) =>
            db.transaction(
                (tx) =>
                    readLinkedMappingOpinions({
                        tx,
                        conversationId,
                        after,
                        limit: 1,
                    }),
                { accessMode: "read only" },
            );
        let page = await read();
        for (const text of [
            "Highest",
            "Tie B",
            "Tie A",
            "Low",
            "New",
            "Edited",
        ]) {
            expect(page.opinions).toEqual([sources.get(text)]);
            if (text !== "Edited") {
                expect(page.next?.candidateId).toBe(frameKey.candidateId);
                page = await read(page.next);
            }
        }
        expect(page.next).toBeUndefined();
        const catalogue = await db.transaction((tx) =>
            readLinkedMappingCatalogue({ tx, conversationId }),
        );
        if (catalogue.kind !== "ranked")
            throw new Error("Missing picker rankings");
        const { approved } = catalogue.outcomes;
        expect(approved.qualifiedOpinionIds).toEqual([
            sources.get("Tie B")?.opinionSlugId,
            sources.get("Tie A")?.opinionSlugId,
            sources.get("Highest")?.opinionSlugId,
        ]);
        expect(approved.lowerRankedOpinionIds).toEqual([
            sources.get("Low")?.opinionSlugId,
        ]);
        expect(catalogue.opinions.map((row) => row.content)).toEqual([
            "New",
            "Edited",
            "Highest",
            "Tie B",
            "Tie A",
            "Low",
        ]);
    });

    it("redacts a hidden checkpoint representative without replacing its stored group description", async () => {
        const frame = await publishedFrame();
        const { conversationId, conversationContentId, opinionGroupSpecId } =
            frame.viewValues;
        const frameKey = {
            ...frame.frameKey,
            mode: "checkpoint",
        } satisfies AnalysisFrameKey;
        await db
            .insert(schema.conversationViewSnapshotCheckpointReasonTable)
            .values({
                conversationId,
                opinionGroupSpecId,
                conversationViewSnapshotId: frameKey.conversationViewSnapshotId,
                reason: "first_displayable_analysis",
            });
        const [opinion] = await db
            .insert(schema.opinionTable)
            .values({
                conversationId,
                slugId: randomUUID().slice(0, 8),
                isSeed: true,
            })
            .returning();
        const text = "Representative source wording";
        const [content] = await db
            .insert(schema.opinionContentTable)
            .values({
                opinionId: opinion.id,
                conversationContentId,
                content: text,
            })
            .returning();
        await db
            .update(schema.opinionTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.opinionTable.id, opinion.id));
        const [evidence] = await db
            .insert(schema.analysisSnapshotOpinionTable)
            .values({
                analysisSnapshotId: frameKey.analysisSnapshotId,
                opinionId: opinion.id,
                opinionContentId: content.id,
                localOpinionIndex: 0,
            })
            .returning();
        await db
            .insert(schema.opinionGroupCandidateOpinionMetricsTable)
            .values({
                candidateId: frameKey.candidateId,
                analysisSnapshotOpinionId: evidence.id,
            });
        const group = first(
            await db
                .select()
                .from(schema.opinionGroupTable)
                .where(
                    and(
                        eq(
                            schema.opinionGroupTable.candidateId,
                            frameKey.candidateId,
                        ),
                        eq(schema.opinionGroupTable.key, "0"),
                    ),
                ),
        );
        await db.insert(schema.opinionGroupOpinionStatsTable).values({
            groupId: group.id,
            analysisSnapshotOpinionId: evidence.id,
            representativeAgreementType: "agree",
            representativeProbabilityAgreement: 1,
            representativeNumAgreement: 1,
            rawRepness: {},
        });
        const request = {
            db: withReplicas(db, [replicaDb]),
            conversationSlugId: frame.conversationSlugId,
            frameKey,
        };
        const read = () =>
            fetchAnalysisFrameGroupsByFrameKey({
                ...request,
                resolveDisplayContentPreferences: englishPreferences,
            });
        await db.insert(schema.opinionModerationTable).values({
            opinionId: opinion.id,
            moderationAction: "move",
            moderationReason: "spam",
            moderationExplanation: "Decision explanation",
        });
        expect((await read()).clusters["0"]?.representative).toMatchObject([
            { content: { status: "visible", html: text } },
        ]);
        await db
            .update(schema.opinionModerationTable)
            .set({ moderationAction: "hide" })
            .where(eq(schema.opinionModerationTable.opinionId, opinion.id));
        const hidden = await read();
        expect(
            first(hidden.clusters["0"]?.representative ?? []).content,
        ).toEqual({ status: "redacted", reason: "hidden_by_moderation" });
        expect(JSON.stringify(hidden)).not.toContain("Decision explanation");
        const labels = await fetchAnalysisFrameGroupLabelsByFrameKey(request);
        expect(labels.labels["0"]).toMatchObject({
            aiLabel: "Group 0",
            aiSummary: "Published group description",
        });
    });

    it("serves ready labels in a genuinely read-only transaction", async () => {
        const frame = await publishedFrame();
        const labels = await db.transaction(async (tx) => {
            await tx.execute(sql`SET TRANSACTION READ ONLY`);
            return await fetchAnalysisFrameGroupLabelsByFrameKey({
                db: tx,
                ...frame,
                displayLanguage: "en",
            });
        });
        expect(labels.groupDescriptionDisplay.displayedLocale).toBe("en");
    });

    function localeRequests(candidateId: number) {
        const requests =
            schema.opinionGroupCandidateDescriptionLocaleRequestTable;
        return db
            .select()
            .from(requests)
            .where(eq(requests.candidateId, candidateId));
    }
    async function descriptionRequest({
        conversationSlugId,
        displayLanguage,
    }: {
        conversationSlugId: string;
        displayLanguage: string;
    }) {
        const scope = {
            db: withReplicas(db, [replicaDb]),
            conversationSlugId,
            displayLanguage,
            audience: { kind: "participant" } as const,
            resolveDisplayContentPreferences: englishPreferences,
        };
        const report = await readMappingReport(scope);
        if (report.kind !== "report" || !report.frame)
            throw new Error("Missing frame");
        expect(report.frame.descriptionAction).toBe("automatic");
        const manifest = await fetchAnalysisFrameManifestByConversationSlugId({
            db: scope.db,
            conversationSlugId,
            displayLanguage,
            includeDescriptionAction: true,
        });
        expect(manifest.descriptions).toMatchObject({
            action: report.frame.descriptionAction,
            descriptionCursor: report.frame.descriptionCursor,
        });
        const request = {
            audience: scope.audience.kind,
            conversationSlugId,
            descriptionCursor: report.frame.descriptionCursor,
        };
        const wake = vi.fn(() => Promise.resolve());
        const submit = (descriptionCursor = request.descriptionCursor) =>
            requestMappingGroupDescriptions({
                ...scope,
                wake,
                request: { ...request, descriptionCursor },
            });
        return Object.assign(submit, { wake });
    }
    it("checks the requested language only when the manifest needs a description action", async () => {
        const { conversationSlugId, descriptionIds } = await publishedFrame();
        const { measuredDb, statements } = measuredReads();
        const input = {
            db: measuredDb,
            conversationSlugId,
            displayLanguage: "fr",
        };
        const read = fetchAnalysisFrameManifestByConversationSlugId;
        expect((await read(input)).descriptions).toBeUndefined();
        expect(statements.join(" ")).not.toContain(
            "opinion_group_description_translation",
        );
        const optedIn = { ...input, includeDescriptionAction: true };
        expect(
            (await read({ ...optedIn, displayLanguage: "en" })).descriptions,
        ).toBeUndefined();
        expect((await read(optedIn)).descriptions?.action).toBe("automatic");
        await db.insert(schema.opinionGroupDescriptionTranslationTable).values(
            descriptionIds.map((descriptionId) => ({
                descriptionId,
                locale: "fr" as const,
                label: "Groupe",
                summary: "Résumé",
            })),
        );
        expect((await read(optedIn)).descriptions).toBeUndefined();
    });

    it("keeps the available translation while another group needs translation or generation", async () => {
        const frame = await publishedFrame();
        await db.insert(schema.opinionGroupDescriptionTranslationTable).values({
            descriptionId: frame.descriptionIds[0],
            locale: "fr",
            label: "Groupe A",
            summary: "Résumé",
        });
        const input = { db, ...frame, displayLanguage: "fr" };
        const read = () =>
            fetchAnalysisFrameGroupLabelsByFrameKey({
                ...input,
                includeFallbackLanguage: true,
            });
        expect(await read()).toMatchObject({
            groupDescriptionDisplay: { displayedLocale: "en" },
            labels: {
                "0": { aiLabel: "Groupe A", aiSummary: "Résumé" },
                "1": { aiLabel: "Group 1", isEnglishFallback: true },
            },
        });
        const legacy = await fetchAnalysisFrameGroupLabelsByFrameKey(input);
        expect(legacy.labels["1"]).not.toHaveProperty("isEnglishFallback");
        const work = schema.opinionGroupDescriptionTranslationWorkTable;
        const [job] = await db
            .insert(work)
            .values({
                descriptionId: frame.descriptionIds[1],
                conversationId: frame.viewValues.conversationId,
                locale: "fr",
            })
            .returning();
        expect((await read()).labels["1"]?.translationState).toBe("queued");
        await db
            .update(work)
            .set({
                lastErrorAt: new Date(),
                leaseOwner: "retry",
                leaseToken: randomUUID(),
                leaseExpiresAt: new Date(Date.now() + 60_000),
            })
            .where(eq(work.id, job.id));
        const processing = await read();
        expect(processing.labels["1"]?.translationState).toBe("processing");
        expect(processing.labels["0"]?.translationState).toBeUndefined();
        expect(
            (await fetchAnalysisFrameGroupLabelsByFrameKey(input)).labels["1"],
        ).not.toHaveProperty("translationState");
        await db
            .update(work)
            .set({ leaseExpiresAt: new Date(0) })
            .where(eq(work.id, job.id));
        expect((await read()).labels["1"]?.translationState).toBe("failed");
        await db
            .update(schema.opinionGroupLineageTable)
            .set({ systemDescriptionId: null })
            .where(eq(schema.opinionGroupLineageTable.id, frame.lineageIds[1]));
        const partial = await read();
        expect(partial.groupDescriptionDisplay.displayedLocale).toBeNull();
        expect(partial.labels["0"]?.aiLabel).toBe("Groupe A");
        expect(partial.labels["1"]).toBeUndefined();
        await descriptionRequest(input);
        expect(await localeRequests(frame.frameKey.candidateId)).toEqual([]);
    });

    it("only requests missing English descriptions through the separate action", async () => {
        const frame = await publishedFrame();
        await db
            .update(schema.opinionGroupLineageTable)
            .set({ systemDescriptionId: null })
            .where(
                inArray(schema.opinionGroupLineageTable.id, frame.lineageIds),
            );
        const labels = await fetchAnalysisFrameGroupLabelsByFrameKey({
            db,
            ...frame,
        });
        expect(labels.labels).toEqual({});
        const request = await descriptionRequest({
            ...frame,
            displayLanguage: "en",
        });
        await expect(request("stale")).rejects.toMatchObject({
            statusCode: 409,
        });
        expect(await localeRequests(frame.frameKey.candidateId)).toEqual([]);
        await request();
        expect(request.wake).toHaveBeenCalledWith(
            expect.objectContaining({ translate: false }),
        );
        expect(await localeRequests(frame.frameKey.candidateId)).toMatchObject([
            { locale: "en" },
        ]);
        expect(
            await db
                .select()
                .from(schema.opinionGroupLineageDescriptionWorkTable),
        ).toEqual([]);
    });

    it("uses the current frame and records translation demand only once when the replica is stale", async () => {
        const frame = await publishedFrame();
        const read = () =>
            fetchAnalysisFrameGroupLabelsByFrameKey({
                db: withReplicas(db, [replicaDb]),
                ...frame,
                displayLanguage: "fr",
            });
        expect((await read()).groupDescriptionDisplay.displayedLocale).toBe(
            "en",
        );
        const request = await descriptionRequest({
            ...frame,
            displayLanguage: "fr",
        });
        expect(await localeRequests(frame.frameKey.candidateId)).toEqual([]);
        await Promise.all([request(), request()]);
        const before = await localeRequests(frame.frameKey.candidateId);
        expect(before).toMatchObject([{ locale: "fr" }]);
        await request();
        await read();
        expect(request.wake).toHaveBeenCalledTimes(1);
        expect(request.wake).toHaveBeenCalledWith(
            expect.objectContaining({ translate: true }),
        );
        expect(await localeRequests(frame.frameKey.candidateId)).toEqual(
            before,
        );
    });

    it("scopes live verification to the signed reader, grouping and locale while retaining quota", async () => {
        const container = await new GenericContainer("valkey/valkey:8")
            .withExposedPorts(6379)
            .start();
        const rateLimitScript = new Script(
            CONTENT_TRANSLATION_USER_RATE_LIMIT_SCRIPT,
        );
        const queueScript = new Script(ENQUEUE_CONTENT_TRANSLATION_WORK_SCRIPT);
        let client: GlideClient | undefined;
        try {
            client = await GlideClient.createClient({
                addresses: [
                    {
                        host: container.getHost(),
                        port: container.getMappedPort(6379),
                    },
                ],
                defaultDecoder: Decoder.String,
            });
            const frame = await publishedFrame();
            const manifest =
                await fetchAnalysisFrameManifestByConversationSlugId({
                    db,
                    conversationSlugId: frame.conversationSlugId,
                    includeDescriptionAction: true,
                    displayLanguage: "fr",
                });
            if (!manifest.descriptions)
                throw new Error("Expected translation demand");
            const request = {
                audience: "participant" as const,
                conversationSlugId: frame.conversationSlugId,
                descriptionCursor: manifest.descriptions.descriptionCursor,
            };
            const reader = {
                didWrite: "device-a",
                deviceStatus: anonymousDeviceStatus(),
                displayLanguage: "fr" as const,
                token: undefined,
                onRateLimited: vi.fn(),
            };
            const verifyChallenge = vi.fn((token: string) =>
                Promise.resolve(token === "valid"),
            );
            const service = createReaderTranslationService({
                db,
                valkeyRef: { current: client },
                queueScript,
                rateLimitScript,
                requireMappingVerification: true,
                verifyChallenge,
                availability: createContentTranslationAvailabilityService(db),
                log: { info: vi.fn(), error: vi.fn() },
                logProviderError: vi.fn(),
            });
            const send = service.requestMappingDescriptions;
            const challenge = { statusCode: 428 };
            await expect(send({ reader, request })).rejects.toMatchObject(
                challenge,
            );
            await expect(
                send({ reader: { ...reader, token: "invalid" }, request }),
            ).rejects.toMatchObject({ statusCode: 403 });
            expect(
                await localeRequests(frame.frameKey.candidateId),
            ).toHaveLength(0);
            await send({ reader: { ...reader, token: "valid" }, request });
            expect(
                await client.zcard(VALKEY_QUEUE_KEYS.MAPPING_TRANSLATION_DIRTY),
            ).toBe(1);
            const [, [key]] = await client.scan("0", {
                match: "mapping:verified:*",
                count: 100,
            });
            expect(await client.ttl(key)).toBeGreaterThan(0);
            expect(await client.ttl(key)).toBeLessThanOrEqual(60);
            await expect(
                send({ reader: { ...reader, didWrite: "device-b" }, request }),
            ).rejects.toMatchObject(challenge);
            await expect(
                send({ reader: { ...reader, displayLanguage: "ja" }, request }),
            ).rejects.toMatchObject(challenge);
            await expect(
                send({ reader, request: { ...request, analysisView: "4" } }),
            ).rejects.toMatchObject(challenge);
            await expect(
                send({
                    reader,
                    request: { ...request, checkpointSlugId: "checkpt1" },
                }),
            ).rejects.toMatchObject(challenge);
            await send({ reader, request });
            expect(verifyChallenge).toHaveBeenCalledTimes(2);
            expect(
                await localeRequests(frame.frameKey.candidateId),
            ).toHaveLength(1);
            await client.set(
                "content-translation:rate-limit:user:device-a",
                "20",
            );
            await expect(send({ reader, request })).rejects.toMatchObject({
                statusCode: 429,
            });
            await client.del([key]);
            await expect(send({ reader, request })).rejects.toMatchObject(
                challenge,
            );
        } finally {
            client?.close();
            rateLimitScript.release();
            queueScript.release();
            await container.stop();
        }
    }, 60_000);

    it("keeps AI-disabled frames read-only even when labels are empty", async () => {
        const frame = await publishedFrame();
        await db
            .update(schema.polisConversationConfigTable)
            .set({ aiLabelingEnabled: false })
            .where(
                eq(schema.polisConversationConfigTable.id, frame.polisConfigId),
            );
        const labels = await db.transaction(async (tx) => {
            await tx.execute(sql`SET TRANSACTION READ ONLY`);
            return await fetchAnalysisFrameGroupLabelsByFrameKey({
                db: tx,
                ...frame,
                displayLanguage: "fr",
            });
        });
        expect(labels.labels).toEqual({});
        const manifest = await fetchAnalysisFrameManifestByConversationSlugId({
            db,
            conversationSlugId: frame.conversationSlugId,
            displayLanguage: "fr",
            includeDescriptionAction: true,
        });
        expect(manifest.descriptions).toBeUndefined();
    });

    it("rejects unpublished frames and frame keys from a different conversation", async () => {
        const frame = await publishedFrame();
        await db
            .update(schema.conversationViewSnapshotTable)
            .set({ activatedAt: null })
            .where(
                eq(
                    schema.conversationViewSnapshotTable.id,
                    frame.frameKey.conversationViewSnapshotId,
                ),
            );
        await expect(
            fetchAnalysisFrameGroupLabelsByFrameKey({
                db,
                ...frame,
            }),
        ).rejects.toThrow("not available");
        const other = await publishedFrame();
        await expect(
            fetchAnalysisFrameGroupLabelsByFrameKey({
                db,
                conversationSlugId: frame.conversationSlugId,
                frameKey: other.frameKey,
            }),
        ).rejects.toThrow("not available");
    });
});
