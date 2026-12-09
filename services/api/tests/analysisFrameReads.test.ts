import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    fetchAnalysisFrameGroupsByFrameKey,
    fetchAnalysisFrameGroupLabelsByFrameKey,
    fetchAnalysisFrameManifestByConversationSlugId,
} from "../src/service/comment.js";
import { fetchAnalysisCheckpointsByConversationSlugId } from "../src/service/conversationViewSnapshot.js";
import { getDescriptionTextsByGroupId } from "../src/service/opinionGroupAnalysis.js";
import { readLinkedMappingOpinions } from "../src/service/linkedMappingOpinions.js";
import * as schema from "../src/shared-backend/schema.js";
import { Dto, type AnalysisFrameKey } from "../src/shared/types/dto.js";
import { readDbFixtureSql } from "./dbFixture.js";

function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing test fixture row");
    return row;
}

describe("published analysis frame reads", () => {
    let container: StartedTestContainer;
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    let replicaClient: postgres.Sql;
    let replicaDb: PostgresJsDatabase;

    beforeAll(async () => {
        container = await new GenericContainer("postgres:16-alpine")
            .withEnvironment({
                POSTGRES_USER: "postgres",
                POSTGRES_PASSWORD: "postgres",
                POSTGRES_DB: "agora_test",
            })
            .withExposedPorts(5432)
            .start();
        client = postgres({
            host: container.getHost(),
            port: container.getMappedPort(5432),
            username: "postgres",
            password: "postgres",
            database: "agora_test",
        });
        db = drizzle({ client });
        await client.unsafe(readDbFixtureSql("analysis-frame-reads.sql"));
        await client.unsafe('CREATE DATABASE "agora_replica"');
        replicaClient = postgres({
            host: container.getHost(),
            port: container.getMappedPort(5432),
            username: "postgres",
            password: "postgres",
            database: "agora_replica",
        });
        replicaDb = drizzle({ client: replicaClient });
        await replicaClient.unsafe(
            readDbFixtureSql("analysis-frame-reads.sql"),
        );
    }, 120_000);
    afterAll(async () => {
        await replicaClient?.end({ timeout: 5 });
        await client?.end({ timeout: 5 });
        await container?.stop();
    });

    it("loads localized descriptions in one query with admin and English fallback", async () => {
        const system = first(
            await db
                .insert(schema.opinionGroupDescriptionTable)
                .values({
                    locale: "en",
                    label: "System",
                    summary: "System summary",
                })
                .returning(),
        );
        const fallback = first(
            await db
                .insert(schema.opinionGroupDescriptionTable)
                .values({
                    locale: "en",
                    label: "Fallback",
                    summary: "Fallback summary",
                })
                .returning(),
        );
        const admin = first(
            await db
                .insert(schema.opinionGroupDescriptionTable)
                .values({
                    locale: "en",
                    label: "Admin",
                    summary: "Admin summary",
                })
                .returning(),
        );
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
        const statements: string[] = [];
        const measuredDb = drizzle({
            client,
            logger: {
                logQuery(query) {
                    statements.push(query);
                },
            },
        });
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
        const statements: string[] = [];
        const measuredDb = drizzle({
            client,
            logger: {
                logQuery(query) {
                    statements.push(query);
                },
            },
        });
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

    async function publishedFrame() {
        const slug = randomUUID().slice(0, 8);
        const project = first(
            await db
                .insert(schema.projectTable)
                .values({
                    slug,
                    title: "Frame test",
                    directoryVisibility: "listed",
                })
                .returning(),
        );
        const config = first(
            await db
                .insert(schema.polisConversationConfigTable)
                .values({ aiLabelingEnabled: true })
                .returning(),
        );
        const conversation = first(
            await db
                .insert(schema.conversationTable)
                .values({
                    slugId: slug,
                    projectId: project.id,
                    polisConfigId: config.id,
                })
                .returning(),
        );
        const content = first(
            await db
                .insert(schema.conversationContentTable)
                .values({
                    conversationId: conversation.id,
                    title: "Frame test",
                })
                .returning(),
        );
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.conversationTable.id, conversation.id));
        const analysisSpec = first(
            await db
                .insert(schema.analysisSpecTable)
                .values({ analysisFamily: "opinion_groups" })
                .returning(),
        );
        const spec = first(
            await db
                .insert(schema.opinionGroupSpecTable)
                .values({
                    analysisSpecId: analysisSpec.id,
                    key: slug,
                    version: 1,
                    reducer: "pca",
                    clusterer: "kmeans",
                    selectionPolicy: "silhouette_size_balance",
                    minClusterableParticipants: 2,
                    minVotesPerParticipant: 1,
                    maxGroupCount: 2,
                })
                .returning(),
        );
        const variant = first(
            await db
                .insert(schema.opinionGroupVariantTable)
                .values({ opinionGroupSpecId: spec.id, groupCount: 2 })
                .returning(),
        );
        const input = first(
            await db
                .insert(schema.analysisInputSnapshotTable)
                .values({
                    conversationId: conversation.id,
                    dataGeneration: 1,
                    inputHash: slug,
                    opinionCount: 0,
                    participantCount: 0,
                    voteCount: 0,
                    compression: "zstd",
                    payload: "",
                })
                .returning(),
        );
        const snapshot = first(
            await db
                .insert(schema.analysisSnapshotTable)
                .values({
                    conversationId: conversation.id,
                    conversationContentId: content.id,
                    inputSnapshotId: input.id,
                    dataGeneration: 1,
                    computedAt: new Date(),
                })
                .returning(),
        );
        const result = first(
            await db
                .insert(schema.analysisSnapshotResultTable)
                .values({
                    conversationId: conversation.id,
                    analysisSnapshotId: snapshot.id,
                    opinionGroupSpecId: spec.id,
                    outcome: "success",
                })
                .returning(),
        );
        const scope = first(
            await db
                .insert(schema.opinionGroupLineageScopeTable)
                .values({
                    conversationId: conversation.id,
                    opinionGroupVariantId: variant.id,
                })
                .returning(),
        );
        const candidate = first(
            await db
                .insert(schema.opinionGroupCandidateTable)
                .values({
                    snapshotResultId: result.id,
                    opinionGroupVariantId: variant.id,
                    scopeId: scope.id,
                    outcome: "success",
                })
                .returning(),
        );
        await db
            .insert(schema.opinionGroupCandidateAssessmentTable)
            .values({ candidateId: candidate.id, selectionScore: 0.9 });
        const lineageIds: number[] = [];
        for (const key of ["0", "1"]) {
            const description = first(
                await db
                    .insert(schema.opinionGroupDescriptionTable)
                    .values({
                        locale: "en",
                        label: `Group ${key}`,
                        summary: "Published group description",
                    })
                    .returning(),
            );
            const lineage = first(
                await db
                    .insert(schema.opinionGroupLineageTable)
                    .values({
                        scopeId: scope.id,
                        systemDescriptionId: description.id,
                    })
                    .returning(),
            );
            lineageIds.push(lineage.id);
            await db.insert(schema.opinionGroupTable).values({
                candidateId: candidate.id,
                lineageId: lineage.id,
                scopeId: scope.id,
                externalId: Number(key),
                key,
                numUsers: 1,
            });
        }
        const viewValues = {
            conversationId: conversation.id,
            conversationContentId: content.id,
            opinionGroupSpecId: spec.id,
            analysisSnapshotId: snapshot.id,
            viewReason: "analysis_completed",
            isClosed: false,
            opinionCount: 0,
            voteCount: 0,
            participantCount: 2,
            totalOpinionCount: 0,
            totalVoteCount: 0,
            totalParticipantCount: 2,
            moderatedOpinionCount: 0,
            hiddenOpinionCount: 0,
            activatedAt: new Date(),
        } satisfies typeof schema.conversationViewSnapshotTable.$inferInsert;
        const view = first(
            await db
                .insert(schema.conversationViewSnapshotTable)
                .values(viewValues)
                .returning(),
        );
        return {
            conversationSlugId: slug,
            polisConfigId: config.id,
            lineageIds,
            frameKey: {
                mode: "live",
                conversationViewSnapshotId: view.id,
                analysisSnapshotId: snapshot.id,
                candidateId: candidate.id,
            } satisfies Parameters<
                typeof fetchAnalysisFrameGroupLabelsByFrameKey
            >[0]["frameKey"],
            viewValues,
        };
    }

    it("keeps a resolved live frame readable after a newer frame publishes", async () => {
        const frame = await publishedFrame();
        await db
            .insert(schema.conversationViewSnapshotTable)
            .values(frame.viewValues);
        const labels = await fetchAnalysisFrameGroupLabelsByFrameKey({
            db,
            ...frame,
        });
        expect(labels.frameKey).toEqual(frame.frameKey);
        expect(Object.keys(labels.labels)).toEqual(["0", "1"]);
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
        const close = first(
            await db
                .insert(schema.conversationAnalysisCloseTable)
                .values({
                    conversationId,
                    closeEpoch,
                    finalizedAt,
                    sourceRevision: 1,
                })
                .returning(),
        );
        await db.insert(schema.polisAnalysisCloseTable).values({
            closeId: close.id,
            conversationId,
            opinionGroupSpecId,
            originalViewSnapshotId: originalViewId,
        });
        const capture = first(
            await db
                .select({ id: schema.analysisSnapshotTable.inputSnapshotId })
                .from(schema.analysisSnapshotTable)
                .where(
                    eq(
                        schema.analysisSnapshotTable.id,
                        frame.frameKey.analysisSnapshotId,
                    ),
                ),
        );
        // Keep the candidate fixed; this fixture isolates view admission. The
        // worker integration tests cover the generation's numerical capture.
        const stage = async (dataGeneration: number) => {
            await db.insert(schema.polisAnalysisCloseGenerationTable).values({
                closeId: close.id,
                conversationId,
                dataGeneration,
                inputSnapshotId: capture.id,
            });
            const view = first(
                await db
                    .insert(schema.conversationViewSnapshotTable)
                    .values({
                        ...frame.viewValues,
                        isClosed: true,
                        activatedAt: null,
                        closeReplacementGeneration: dataGeneration,
                    })
                    .returning(),
            );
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
        const replacement = await stage(2);
        const initial = Dto.analysisFrameManifest.parse(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        );
        expect(initial).toMatchObject({
            frameKey: frame.frameKey,
            closedAnalysisSelection: {
                closeId: close.id,
                selectionRevision: 0,
                servedInputMode: "closing",
                status: "ready",
            },
        });
        expect(
            Dto.closedAnalysisSelection.safeParse({
                ...initial.closedAnalysisSelection,
                requestedInputMode: "live",
            }).success,
        ).toBe(false);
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
                requestedResultRevision: 2,
                servedResultRevision: 2,
                selectionRevision: 2,
            })
            .where(eq(closeTable.id, close.id));
        await db
            .update(closeTable)
            .set({
                selectedInputMode: "live",
                requestedResultRevision: 3,
                selectionRevision: 3,
            })
            .where(eq(closeTable.id, close.id));
        expect(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        ).toMatchObject({
            frameKey: replacement,
            closedAnalysisSelection: {
                closeId: close.id,
                selectionRevision: 3,
                requestedInputMode: "live",
                servedInputMode: "closing",
                status: "pending",
            },
        });
        await db.insert(schema.analysisWorkStateTable).values({
            conversationId,
            opinionGroupSpecId,
            nonRetryableGeneration: 3,
            nonRetryableAnalysisEngineEpoch: 1,
        });
        expect(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        ).toMatchObject({
            frameKey: replacement,
            closedAnalysisSelection: {
                requestedInputMode: "live",
                servedInputMode: "closing",
                status: "failed",
            },
        });
        // Reuse the fixture's ordinary snapshot for a second activated view.
        // No stored close generation or checkpoint reason is involved.
        const liveView = first(
            await db
                .insert(schema.conversationViewSnapshotTable)
                .values({ ...frame.viewValues, isClosed: true })
                .returning(),
        );
        const newer = {
            ...frame.frameKey,
            conversationViewSnapshotId: liveView.id,
        };
        expect(
            (await fetchAnalysisFrameManifestByConversationSlugId(read))
                .frameKey,
        ).toEqual(replacement);
        await db
            .update(closeTable)
            .set({
                servedInputMode: "live",
                requestedResultRevision: 1,
                servedResultRevision: 1,
                selectionRevision: 4,
            })
            .where(eq(closeTable.id, close.id));
        expect(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        ).toMatchObject({
            frameKey: newer,
            closedAnalysisSelection: {
                selectionRevision: 4,
                servedInputMode: "live",
                status: "ready",
            },
        });
        // Switching back to a previously published result can lower the
        // snapshot id while increasing the selection revision.
        await db
            .update(closeTable)
            .set({
                selectedInputMode: "closing",
                servedInputMode: "closing",
                requestedResultRevision: 2,
                servedResultRevision: 2,
                selectionRevision: 5,
            })
            .where(eq(closeTable.id, close.id));
        expect(
            await fetchAnalysisFrameManifestByConversationSlugId(read),
        ).toMatchObject({
            frameKey: replacement,
            closedAnalysisSelection: {
                selectionRevision: 5,
                servedInputMode: "closing",
                status: "ready",
            },
        });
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
        const lastClosingFrame = await stage(4);
        await publish(4);
        const closingFrame = {
            ...lastClosingFrame,
            mode: "checkpoint",
        } satisfies AnalysisFrameKey;
        expect(historical.frameKey).toEqual({
            ...replacement,
            mode: "checkpoint",
        });
        expect(historical.closedAnalysisSelection).toBeUndefined();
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
        expect(
            (await fetchAnalysisCheckpointsByConversationSlugId(read)).map(
                (checkpoint) => checkpoint.conversationViewSnapshotId,
            ),
        ).toEqual([originalViewId]);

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
        expect(
            (await fetchAnalysisFrameManifestByConversationSlugId(read))
                .frameKey,
        ).toEqual(newer);
        expect(
            (await fetchAnalysisFrameManifestByConversationSlugId(closingLink))
                .frameKey,
        ).toEqual(closingFrame);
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
            const opinion = first(
                await db
                    .insert(schema.opinionTable)
                    .values({
                        conversationId,
                        isSeed: true,
                        slugId: randomUUID().slice(0, 8),
                    })
                    .returning(),
            );
            const version = {
                opinionId: opinion.id,
                conversationContentId,
                content: text,
            };
            const original = first(
                await db
                    .insert(schema.opinionContentTable)
                    .values(version)
                    .returning(),
            );
            if (agreement !== null) {
                const frozen = first(
                    await db
                        .insert(schema.analysisSnapshotOpinionTable)
                        .values({
                            analysisSnapshotId: frameKey.analysisSnapshotId,
                            opinionId: opinion.id,
                            opinionContentId: original.id,
                            localOpinionIndex: index,
                            numAgrees: text === "Highest" ? 1 : 100,
                        })
                        .returning(),
                );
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
        type Page = Awaited<ReturnType<typeof readLinkedMappingOpinions>>;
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
            expect(page.opinions).toEqual([
                {
                    content: text,
                    opinionSlugId: expect.any(String),
                    sourceVersion: expect.any(String),
                },
            ]);
            if (text !== "Edited") {
                expect(page.next?.candidateId).toBe(frameKey.candidateId);
                page = await read(page.next);
            }
        }
        expect(page.next).toBeUndefined();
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
        const opinion = first(
            await db
                .insert(schema.opinionTable)
                .values({
                    conversationId,
                    slugId: randomUUID().slice(0, 8),
                    isSeed: true,
                })
                .returning(),
        );
        const text = "Representative source wording";
        const content = first(
            await db
                .insert(schema.opinionContentTable)
                .values({
                    opinionId: opinion.id,
                    conversationContentId,
                    content: text,
                })
                .returning(),
        );
        await db
            .update(schema.opinionTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.opinionTable.id, opinion.id));
        const evidence = first(
            await db
                .insert(schema.analysisSnapshotOpinionTable)
                .values({
                    analysisSnapshotId: frameKey.analysisSnapshotId,
                    opinionId: opinion.id,
                    opinionContentId: content.id,
                    localOpinionIndex: 0,
                })
                .returning(),
        );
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
                resolveDisplayContentPreferences: async () => ({
                    displayLanguage: "en",
                    targetLanguage: "en",
                    spokenLanguages: [],
                    translationAllowed: false,
                }),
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

    it("records missing translation demand once without rewriting it on every read", async () => {
        const frame = await publishedFrame();
        const read = async () =>
            await fetchAnalysisFrameGroupLabelsByFrameKey({
                db,
                ...frame,
                displayLanguage: "fr",
            });
        expect((await read()).groupDescriptionDisplay.displayedLocale).toBe(
            "en",
        );
        const before = await db
            .select()
            .from(schema.opinionGroupCandidateDescriptionLocaleRequestTable)
            .where(
                and(
                    eq(
                        schema
                            .opinionGroupCandidateDescriptionLocaleRequestTable
                            .candidateId,
                        frame.frameKey.candidateId,
                    ),
                    eq(
                        schema
                            .opinionGroupCandidateDescriptionLocaleRequestTable
                            .locale,
                        "fr",
                    ),
                ),
            );
        await read();
        expect(
            await db
                .select()
                .from(schema.opinionGroupCandidateDescriptionLocaleRequestTable)
                .where(
                    eq(
                        schema
                            .opinionGroupCandidateDescriptionLocaleRequestTable
                            .candidateId,
                        frame.frameKey.candidateId,
                    ),
                ),
        ).toEqual(before);
    });

    it("still requests English descriptions for a newly selected unlabelled candidate", async () => {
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
        expect(
            await db
                .select()
                .from(schema.opinionGroupCandidateDescriptionLocaleRequestTable)
                .where(
                    eq(
                        schema
                            .opinionGroupCandidateDescriptionLocaleRequestTable
                            .candidateId,
                        frame.frameKey.candidateId,
                    ),
                ),
        ).toMatchObject([{ locale: "en" }]);
        expect(
            await db
                .select()
                .from(schema.opinionGroupLineageDescriptionWorkTable),
        ).toEqual([]);
    });

    it("uses the current frame and records locale demand when the replica is stale", async () => {
        const frame = await publishedFrame();
        const labels = await fetchAnalysisFrameGroupLabelsByFrameKey({
            db: withReplicas(db, [replicaDb]),
            ...frame,
            displayLanguage: "fr",
        });
        expect(labels.groupDescriptionDisplay.displayedLocale).toBe("en");
        expect(
            await db
                .select()
                .from(schema.opinionGroupCandidateDescriptionLocaleRequestTable)
                .where(
                    eq(
                        schema
                            .opinionGroupCandidateDescriptionLocaleRequestTable
                            .candidateId,
                        frame.frameKey.candidateId,
                    ),
                ),
        ).toMatchObject([{ locale: "fr" }]);
    });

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
