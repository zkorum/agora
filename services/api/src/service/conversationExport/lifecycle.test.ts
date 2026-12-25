import { readFile } from "node:fs/promises";
import { eq, sql, TransactionRollbackError } from "drizzle-orm";
import { pushTestSchema } from "../../../tests/pushTestSchema.js";
import { withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { drizzle as drizzleNodePostgres } from "drizzle-orm/node-postgres";
import { Dto } from "@/shared/types/dto.js";
import { Pool } from "pg";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    conversationTable,
    conversationContentTable,
    conversationExportArtifactTable,
    conversationExportObjectTable,
    conversationExportGenerationTable,
    conversationExportRequestTable,
    conversationExportRequestFileTable,
    polisConversationConfigTable,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import * as schema from "@/shared-backend/schema.js";
import type { generatePresignedUrl } from "../s3.js";
import type { getConversationViewAccessLevelForConversation } from "../conversationAccess.js";

const mocks = vi.hoisted(() => ({
    delete: vi.fn(),
    sign: vi.fn<typeof generatePresignedUrl>(),
    access: vi.fn<typeof getConversationViewAccessLevelForConversation>(),
}));

vi.mock("@/app.js", () => ({
    config: {
        EXPORT_CONVOS_S3_PRESIGNED_URL_EXPIRY_SECONDS: 300,
        EXPORT_CONVOS_COOLDOWN_SECONDS: 0,
        EXPORT_CONVOS_EXPIRY_DAYS: 30,
    },
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../s3.js", () => ({
    deleteFromS3: mocks.delete,
    generatePresignedUrl: mocks.sign,
}));
vi.mock("../conversationAccess.js", () => ({
    getConversationViewAccessLevelForConversation: mocks.access,
}));
import { requestConversationExport } from "./core.js";
import { getConversationExportHistory } from "./history.js";
import { getConversationExportStatus } from "./status.js";
import { getExportReadinessForConversation } from "./readiness.js";
import { deleteConversationExport } from "./lifecycle.js";
import { cleanupExportObjects } from "./storage.js";
process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";
const USER_ID = "00000000-0000-4000-8000-000000000001";
describe("export lifecycle with a stale replica", () => {
    const containers: StartedTestContainer[] = [];
    const clients: postgres.Sql[] = [];
    let primary: PostgresJsDatabase;
    let replica: PostgresJsDatabase;
    let db: PostgresJsDatabase;
    beforeAll(async () => {
        const createDatabase = async (): Promise<PostgresJsDatabase> => {
            const container = await new GenericContainer("postgres:16-alpine")
                .withEnvironment({
                    POSTGRES_USER: "postgres",
                    POSTGRES_PASSWORD: "postgres",
                    POSTGRES_DB: "agora_test",
                })
                .withExposedPorts(5432)
                .start();
            containers.push(container);
            const connection = {
                host: container.getHost(),
                port: container.getMappedPort(5432),
                database: "agora_test",
                username: "postgres",
                password: "postgres",
            };
            const client = postgres(connection);
            clients.push(client);
            const database = drizzle({ client });
            const pool = new Pool({ ...connection, user: connection.username });
            try {
                await pushTestSchema(drizzleNodePostgres({ client: pool }));
                await pool.query(
                    await readFile(
                        new URL(
                            "../../../scripts/prepare-polis-retention-contract.sql",
                            import.meta.url,
                        ),
                        "utf8",
                    ),
                );
                await pool.query(`
                    CREATE TABLE project_survey_revision (project_id integer);
                    CREATE TABLE project_survey_answer (write_in_version uuid);
                    ALTER TABLE conversation_analysis_close ADD COLUMN served_input_mode text;
                    ALTER TABLE survey_answer ADD COLUMN text_value_html text, ADD COLUMN text_value_plain_text text;
                    ALTER TABLE survey_answer_option ADD COLUMN text_value_plain_text text;
                `);
                for (const migration of [
                    "V0118.1__checkpoint_export_lifecycle.sql",
                    "V0118.2__export_ai_label_visibility.sql",
                    "V0120.9__retain_served_export_inputs.sql",
                    "V0123.3__retire_survey_text_trigger_dependencies.sql",
                    "V0134.1__revoke_survey_write_ins.sql",
                    "V0144.1__restore_closing_results.sql",
                    "V0146.2__pin_closing_exports.sql",
                    "V0147.4__prepare_export_reference_cleanup.sql",
                ]) {
                    await pool.query(
                        await readFile(
                            new URL(
                                `../../../database/flyway/${migration}`,
                                import.meta.url,
                            ),
                            "utf8",
                        ),
                    );
                }
                await pool.query(`
                    DROP TABLE project_survey_revision, project_survey_answer;
                    ALTER TABLE conversation_analysis_close DROP COLUMN served_input_mode;
                    ALTER TABLE survey_answer DROP COLUMN text_value_html, DROP COLUMN text_value_plain_text;
                    ALTER TABLE survey_answer_option DROP COLUMN text_value_plain_text;
                `);
                await pool.query(
                    await readFile(
                        new URL(
                            "../../../database/flyway/V0140.2__retire_project_survey_triggers.sql",
                            import.meta.url,
                        ),
                        "utf8",
                    ),
                );
            } finally {
                await pool.end();
            }
            return database;
        };
        // Independent databases make replica lag deterministic: its rows never advance.
        [primary, replica] = await Promise.all([
            createDatabase(),
            createDatabase(),
        ]);
        db = withReplicas(primary, [replica]);
    }, 120_000);

    afterAll(async () => {
        await Promise.all(
            clients.map(async (client) => {
                await client.end({ timeout: 5 });
            }),
        );
        await Promise.all(
            containers.map(async (container) => await container.stop()),
        );
    });

    beforeEach(async () => {
        vi.clearAllMocks();
        mocks.delete.mockReset().mockResolvedValue(undefined);
        mocks.access.mockReset().mockResolvedValue("public");
        mocks.sign.mockReset().mockResolvedValue({
            url: "https://example.com/download",
            expiresAt: new Date(Date.now() + 300_000),
        });
        await Promise.all([primary, replica].map(seedDatabase));
    });

    async function seedDatabase(database: PostgresJsDatabase): Promise<void> {
        await database.transaction(async (tx) => {
            await tx.delete(schema.notificationExportTable);
            await tx.delete(schema.notificationTable);
            await tx.delete(schema.realtimeEventOutboxTable);
            await tx
                .update(schema.opinionTable)
                .set({ currentContentId: null });
            await tx.delete(schema.opinionContentTable);
            await tx.delete(schema.opinionTable);
            await tx.delete(conversationExportRequestFileTable);
            await tx.delete(conversationExportRequestTable);
            await tx.delete(conversationExportObjectTable);
            await tx.delete(conversationExportArtifactTable);
            await tx.delete(conversationExportGenerationTable);
            await tx.update(conversationTable).set({ currentContentId: null });
            await tx.delete(conversationContentTable);
            await tx.delete(conversationTable);
            await tx.delete(polisConversationConfigTable);
            await tx.delete(projectTable);
            await tx.delete(userTable);

            const now = new Date();
            await tx
                .insert(userTable)
                .values({ id: USER_ID, username: "export-author" });
            await tx.insert(projectTable).overridingSystemValue().values({
                id: 1,
                slug: "export-project",
                title: "Test project",
                directoryVisibility: "listed",
            });
            await tx
                .insert(polisConversationConfigTable)
                .overridingSystemValue()
                .values({ id: 1 });
            await tx.insert(conversationTable).overridingSystemValue().values({
                id: 1,
                slugId: "convo01",
                projectId: 1,
                polisConfigId: 1,
            });
            await tx
                .insert(conversationContentTable)
                .overridingSystemValue()
                .values({
                    id: 1,
                    conversationId: 1,
                    title: "Test conversation",
                });
            await tx
                .update(conversationTable)
                .set({ currentContentId: 1 })
                .where(eq(conversationTable.id, 1));
            await tx
                .insert(conversationExportGenerationTable)
                .overridingSystemValue()
                .values({
                    id: 1,
                    slugId: "gener01",
                    conversationId: 1,
                    format: "xlsx",
                    includeVotes: false,
                    status: "completed",
                    collectingEndsAt: new Date(now.getTime() - 1000),
                    createdAt: now,
                });
            await tx
                .insert(conversationExportArtifactTable)
                .overridingSystemValue()
                .values({
                    id: 1,
                    generationId: 1,
                    fileType: "bundle",
                    audience: "redacted",
                    fileName: "activity.xlsx",
                    fileSize: 20,
                    recordCount: 1,
                    s3Key: "exports/conversations/native/file.xlsx",
                    status: "completed",
                });
            await tx.insert(conversationExportObjectTable).values({
                artifactId: 1,
                generationAttempt: 1,
                bucketName: "test-exports",
                region: "eu-west-1",
                s3Key: "exports/conversations/native/file.xlsx",
                uploadExpiresAt: now,
                uploadFinishedAt: now,
            });
            await tx
                .insert(conversationExportRequestTable)
                .overridingSystemValue()
                .values({
                    id: 1,
                    slugId: "export1",
                    conversationId: 1,
                    generationId: 1,
                    userId: USER_ID,
                    status: database === primary ? "completed" : "processing",
                    expiresAt: new Date(now.getTime() + 86_400_000),
                    createdAt: now,
                });
            await tx
                .insert(conversationExportRequestFileTable)
                .overridingSystemValue()
                .values({
                    id: 1,
                    requestId: 1,
                    artifactId: 1,
                    fileType: "bundle",
                    audience: "redacted",
                });
        });
    }

    it("rejects requests without native format options and does not serve historical exports", async () => {
        expect(
            Dto.requestConversationExportRequest.safeParse({
                conversationSlugId: "convo01",
            }).success,
        ).toBe(false);
        expect(
            Dto.requestConversationExportRequest.safeParse({
                conversationSlugId: "convo01",
                options: { format: "csv", includeVotes: false },
            }).success,
        ).toBe(false);
        for (const database of [primary, replica]) {
            await database
                .update(conversationExportGenerationTable)
                .set({ format: null });
        }
        await expect(
            getConversationExportStatus({
                db,
                userId: USER_ID,
                exportSlugId: "export1",
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        expect(mocks.sign).not.toHaveBeenCalled();
        expect(
            await getConversationExportHistory({
                db,
                userId: USER_ID,
                conversationSlugId: "convo01",
            }),
        ).toEqual([]);
        expect(
            await getExportReadinessForConversation({
                db,
                userId: USER_ID,
                conversationSlugId: "convo01",
                cooldownSeconds: 120,
            }),
        ).toEqual({ status: "ready" });
        expect(mocks.access).not.toHaveBeenCalled();
        const readiness = () =>
            getExportReadinessForConversation({
                db,
                userId: USER_ID,
                conversationSlugId: "convo01",
                cooldownSeconds: 120,
                includePermissions: true,
            });
        expect(await readiness()).toEqual({
            status: "ready",
            canIncludeVotes: false,
        });
        mocks.access.mockResolvedValue("owner");
        expect(await readiness()).toEqual({
            status: "ready",
            canIncludeVotes: true,
        });
    });

    it("admits a primary-only statement and commits one job and started event for duplicate native submissions", async () => {
        await primary.transaction(async (tx) => {
            await tx.delete(conversationExportRequestFileTable);
            await tx.delete(conversationExportRequestTable);
            await tx.delete(conversationExportObjectTable);
            await tx.delete(conversationExportArtifactTable);
            await tx.delete(conversationExportGenerationTable);
            const [opinion] = await tx
                .insert(schema.opinionTable)
                .values({
                    slugId: "native01",
                    authorId: USER_ID,
                    conversationId: 1,
                })
                .returning({ id: schema.opinionTable.id });
            const [revision] = await tx
                .insert(schema.opinionContentTable)
                .values({
                    conversationContentId: 1,
                    opinionId: opinion.id,
                    content: "Statement",
                })
                .returning({ id: schema.opinionContentTable.id });
            await tx
                .update(schema.opinionTable)
                .set({ currentContentId: revision.id })
                .where(eq(schema.opinionTable.id, opinion.id));
        });
        const submit = () =>
            requestConversationExport({
                db,
                userId: USER_ID,
                conversationSlugId: "convo01",
                options: { format: "xlsx", includeVotes: false },
            });
        // A separate vote-buffer transaction can lock the same conversation even
        // while admission is still open and holds the requester deduplication lock.
        mocks.access
            .mockResolvedValue("owner")
            .mockImplementationOnce(async () => {
                await primary.transaction(async (voter) => {
                    await voter
                        .select({ id: conversationTable.id })
                        .from(conversationTable)
                        .where(eq(conversationTable.id, 1))
                        .for("no key update", { noWait: true });
                });
                return "owner";
            });
        const [first, duplicate] = await Promise.all([submit(), submit()]);
        expect(first).toMatchObject({ success: true, status: "queued" });
        expect(duplicate).toEqual(first);
        expect(
            await primary.select().from(conversationExportGenerationTable),
        ).toHaveLength(1);
        expect(
            await primary.select().from(conversationExportRequestFileTable),
        ).toHaveLength(1);
        expect(
            await primary.select().from(schema.notificationTable),
        ).toMatchObject([{ notificationType: "export_started" }]);
        expect(
            await primary.select().from(schema.realtimeEventOutboxTable),
        ).toMatchObject([{ eventType: "native_export_notification" }]);
    });

    it("pins the retained closing report after all statements are deleted", async () => {
        try {
            await primary.transaction(async (tx) => {
                const conversationId = 1;
                const [analysisSpec] = await tx
                    .insert(schema.analysisSpecTable)
                    .values({ analysisFamily: "opinion_groups" })
                    .returning();
                const [spec] = await tx
                    .insert(schema.opinionGroupSpecTable)
                    .values({
                        analysisSpecId: analysisSpec.id,
                        key: "export",
                        version: 1,
                        reducer: "pca",
                        clusterer: "kmeans",
                        selectionPolicy: "silhouette_size_balance",
                        minClusterableParticipants: 2,
                        minVotesPerParticipant: 1,
                        maxGroupCount: 2,
                    })
                    .returning();
                const publishView = async ({
                    revision,
                    count,
                }: {
                    revision: number;
                    count: number;
                }) => {
                    const when = new Date(Date.UTC(2026, 0, revision));
                    const [input] = await tx
                        .insert(schema.analysisInputSnapshotTable)
                        .values({
                            conversationId,
                            dataGeneration: revision,
                            inputHash: `input-${String(revision)}`,
                            opinionCount: count,
                            participantCount: count,
                            voteCount: count,
                            compression: "zstd",
                            payload: "",
                        })
                        .returning();
                    const [snapshot] = await tx
                        .insert(schema.analysisSnapshotTable)
                        .values({
                            conversationId,
                            inputSnapshotId: input.id,
                            dataGeneration: revision,
                            computedAt: when,
                        })
                        .returning();
                    await tx.insert(schema.analysisSnapshotResultTable).values({
                        conversationId,
                        analysisSnapshotId: snapshot.id,
                        opinionGroupSpecId: spec.id,
                        outcome: "insufficient_data",
                        outcomeReason:
                            count === 0
                                ? "empty_vote_matrix"
                                : "not_enough_clusterable_participants",
                    });
                    const [view] = await tx
                        .insert(schema.conversationViewSnapshotTable)
                        .values({
                            conversationId,
                            analysisSnapshotId: snapshot.id,
                            opinionGroupSpecId: spec.id,
                            viewReason: "analysis_completed",
                            isClosed: true,
                            opinionCount: count,
                            voteCount: count,
                            participantCount: count,
                            totalOpinionCount: count,
                            totalVoteCount: count,
                            totalParticipantCount: count,
                            moderatedOpinionCount: 0,
                            hiddenOpinionCount: 0,
                            activatedAt: when,
                            createdAt: when,
                        })
                        .returning();
                    return { viewId: view.id, inputSnapshotId: input.id };
                };
                const original = await publishView({
                    revision: 1,
                    count: 1,
                });
                const originalViewId = original.viewId;
                const obsolete = await publishView({ revision: 2, count: 1 });
                await publishView({ revision: 3, count: 0 });
                const sources = await tx
                    .insert(schema.analysisExportVoteSourceTable)
                    .values(
                        [original, obsolete].map(({ inputSnapshotId }) => ({
                            inputSnapshotId,
                            participantIndex: 0,
                            opinionIndex: 0,
                        })),
                    )
                    .returning();
                const finalizedAt = new Date("2026-01-03T00:00:00Z");
                const [{ voteBufferEpoch }] = await tx
                    .update(conversationTable)
                    .set({
                        isClosed: true,
                        voteBufferDrained: true,
                        closingTargetRevision: 1,
                        closedFinalizedAt: finalizedAt,
                    })
                    .where(eq(conversationTable.id, conversationId))
                    .returning({
                        voteBufferEpoch: conversationTable.voteBufferEpoch,
                    });
                const [close] = await tx
                    .insert(schema.conversationAnalysisCloseTable)
                    .values({
                        conversationId,
                        closeEpoch: voteBufferEpoch,
                        sourceRevision: 1,
                        finalizedAt,
                    })
                    .returning();
                await tx
                    .insert(
                        schema.conversationViewSnapshotCheckpointReasonTable,
                    )
                    .values({
                        conversationViewSnapshotId: originalViewId,
                        conversationId,
                        opinionGroupSpecId: spec.id,
                        reason: "conversation_closed",
                    });
                await tx.insert(schema.polisAnalysisCloseTable).values({
                    closeId: close.id,
                    conversationId,
                    opinionGroupSpecId: spec.id,
                    originalViewSnapshotId: originalViewId,
                });
                const response = await requestConversationExport({
                    db: tx,
                    userId: USER_ID,
                    conversationSlugId: "convo01",
                    options: { format: "xlsx", includeVotes: false },
                });
                expect(response).toMatchObject({
                    success: true,
                    status: "queued",
                });
                expect(
                    await tx
                        .select()
                        .from(conversationExportGenerationTable)
                        .where(
                            eq(
                                conversationExportGenerationTable.status,
                                "queued",
                            ),
                        ),
                ).toMatchObject([
                    {
                        viewSnapshotId: originalViewId,
                        pinnedClosing: true,
                    },
                ]);
                const [batch] = await tx.execute<{ ids: string[] }>(
                    sql`select public.prepare_export_reference_cleanup()::text[] as ids`,
                );
                expect(batch.ids).toHaveLength(1);
                expect(
                    sources.find((row) => String(row.id) === batch.ids[0]),
                ).toMatchObject({ inputSnapshotId: obsolete.inputSnapshotId });
                tx.rollback();
            });
        } catch (error) {
            if (!(error instanceof TransactionRollbackError)) throw error;
        }
    });

    it("invalidates in-flight exports when AI labeling is switched off", async () => {
        await primary
            .update(polisConversationConfigTable)
            .set({ aiLabelingEnabled: false })
            .where(eq(polisConversationConfigTable.id, 1));
        const [disclosure] = await primary
            .select({
                revision: schema.conversationExportDisclosureTable.revision,
            })
            .from(schema.conversationExportDisclosureTable)
            .where(
                eq(schema.conversationExportDisclosureTable.conversationId, 1),
            );
        expect(disclosure.revision).toBe(1);
    });

    it("revokes an individual matrix on vote withdrawal without removing its counts", async () => {
        await expect(
            primary.transaction(async (tx) => {
                const [statement] = await tx
                    .insert(schema.opinionTable)
                    .values({
                        slugId: "counted",
                        authorId: USER_ID,
                        conversationId: 1,
                    })
                    .returning();
                const [text] = await tx
                    .insert(schema.opinionContentTable)
                    .values({
                        opinionId: statement.id,
                        conversationContentId: 1,
                        content: "Counted",
                    })
                    .returning();
                const [vote] = await tx
                    .insert(schema.voteTable)
                    .values({
                        authorId: USER_ID,
                        opinionId: statement.id,
                    })
                    .returning();
                const [revision] = await tx
                    .insert(schema.voteContentTable)
                    .values({
                        voteId: vote.id,
                        opinionContentId: text.id,
                        vote: "agree",
                    })
                    .returning();
                await tx
                    .update(schema.voteTable)
                    .set({ currentContentId: revision.id })
                    .where(eq(schema.voteTable.id, vote.id));
                const [input] = await tx
                    .insert(schema.analysisInputSnapshotTable)
                    .values({
                        conversationId: 1,
                        dataGeneration: 1,
                        inputHash: "counted",
                        participantCount: 1,
                        opinionCount: 1,
                        voteCount: 1,
                        payload: "matrix",
                        compression: "zstd",
                    })
                    .returning();
                await tx.insert(schema.analysisExportVoteSourceTable).values({
                    inputSnapshotId: input.id,
                    participantIndex: 0,
                    opinionIndex: 0,
                    revisionId: revision.id,
                });
                await tx
                    .update(schema.voteTable)
                    .set({ currentContentId: null })
                    .where(eq(schema.voteTable.id, vote.id));
                const [withdrawn] = await tx
                    .select()
                    .from(schema.analysisInputSnapshotTable)
                    .where(eq(schema.analysisInputSnapshotTable.id, input.id));
                expect(withdrawn.exportVotesRevokedAt).toBeInstanceOf(Date);
                expect(withdrawn.voteCount).toBe(1);
                expect(withdrawn.payload).toEqual(input.payload);
                tx.rollback();
            }),
        ).rejects.toBeInstanceOf(TransactionRollbackError);
    });

    it("does not sign after activity deletion even if export cleanup has not run", async () => {
        await primary.update(conversationTable).set({ currentContentId: null });
        await expect(
            getConversationExportStatus({
                db,
                userId: USER_ID,
                exportSlugId: "export1",
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        expect(mocks.sign).not.toHaveBeenCalled();
    });

    it("does not issue a new download for a deleted requester", async () => {
        await primary
            .update(userTable)
            .set({ isDeleted: true })
            .where(eq(userTable.id, USER_ID));
        await expect(
            getConversationExportStatus({
                db,
                userId: USER_ID,
                exportSlugId: "export1",
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        expect(mocks.sign).not.toHaveBeenCalled();
    });

    it("serves a completed native file despite replica lag", async () => {
        const status = await getConversationExportStatus({
            db,
            exportSlugId: "export1",
            userId: USER_ID,
        });
        expect(status.status).toBe("completed");
        if (status.status !== "completed") {
            throw new Error("Expected completed export status");
        }
        expect(status.bundle).toBeDefined();
        expect(
            await getConversationExportHistory({
                db,
                conversationSlugId: "convo01",
                userId: USER_ID,
            }),
        ).toEqual([expect.objectContaining({ status: "processing" })]);
        expect(
            await getExportReadinessForConversation({
                db,
                conversationSlugId: "convo01",
                userId: USER_ID,
                cooldownSeconds: 120,
            }),
        ).toMatchObject({ status: "cooldown" });
    });

    it("limits the signed download to the request's remaining lifetime", async () => {
        const [request] = await primary
            .update(conversationExportRequestTable)
            .set({ expiresAt: new Date(Date.now() + 30_000) })
            .where(eq(conversationExportRequestTable.id, 1))
            .returning({ expiresAt: conversationExportRequestTable.expiresAt });
        await getConversationExportStatus({
            db,
            userId: USER_ID,
            exportSlugId: "export1",
        });
        const grant = mocks.sign.mock.calls.at(0)?.[0];
        expect(grant?.expiresIn).toBeGreaterThan(0);
        if (grant?.signingDate === undefined)
            throw new Error("Missing download grant");
        expect(
            grant.signingDate.getTime() + grant.expiresIn * 1000,
        ).toBeLessThanOrEqual(request.expiresAt.getTime());
    });

    it("hides expired requests before cleanup and removes the file on deletion", async () => {
        for (const database of [primary, replica]) {
            await database
                .update(conversationExportRequestTable)
                .set({ expiresAt: new Date(0) })
                .where(eq(conversationExportRequestTable.id, 1));
        }
        expect(
            await getConversationExportHistory({
                db,
                userId: USER_ID,
                conversationSlugId: "convo01",
            }),
        ).toEqual([]);
        expect(
            await getConversationExportStatus({
                db,
                userId: USER_ID,
                exportSlugId: "export1",
            }),
        ).toMatchObject({ status: "expired" });
        expect(mocks.sign).not.toHaveBeenCalled();
        await deleteConversationExport({ db, exportSlugId: "export1" });
        expect(mocks.delete).not.toHaveBeenCalled();
        const sweep = () => cleanupExportObjects({ db, mode: "execute" });
        expect(await sweep()).toEqual({ queued: 1, deleted: 1, failed: 0 });
        expect(await sweep()).toEqual({ queued: 0, deleted: 0, failed: 0 });
        expect(mocks.delete).toHaveBeenCalledOnce();
        expect(
            await getConversationExportStatus({
                db,
                exportSlugId: "export1",
                userId: USER_ID,
            }),
        ).toMatchObject({ status: "expired" });
    });

    it("ignores an artifact key with no registered upload", async () => {
        await primary.delete(conversationExportObjectTable);
        const params = { db, exportSlugId: "export1", userId: USER_ID };
        expect(await getConversationExportStatus(params)).not.toHaveProperty(
            "bundle",
        );
        expect(mocks.sign).not.toHaveBeenCalled();
        await deleteConversationExport(params);
        expect(await cleanupExportObjects({ db, mode: "execute" })).toEqual({
            queued: 0,
            deleted: 0,
            failed: 0,
        });
        expect(mocks.delete).not.toHaveBeenCalled();
    });

    it("retains artifacts while another live request still references the generation", async () => {
        await primary
            .insert(conversationExportRequestTable)
            .overridingSystemValue()
            .values({
                id: 2,
                slugId: "export2",
                conversationId: 1,
                generationId: 1,
                userId: USER_ID,
                status: "completed",
                expiresAt: new Date(Date.now() + 86_400_000),
            });
        await primary
            .insert(conversationExportRequestFileTable)
            .overridingSystemValue()
            .values({
                id: 3,
                requestId: 2,
                artifactId: 1,
                fileType: "bundle",
                audience: "redacted",
            });
        await primary
            .update(conversationExportRequestTable)
            .set({ expiresAt: new Date(0) })
            .where(eq(conversationExportRequestTable.id, 1));
        await deleteConversationExport({ db, exportSlugId: "export1" });
        expect(mocks.delete).not.toHaveBeenCalled();
        expect(await cleanupExportObjects({ db, mode: "execute" })).toEqual({
            queued: 0,
            deleted: 0,
            failed: 0,
        });
        expect(
            await getConversationExportStatus({
                db,
                userId: USER_ID,
                exportSlugId: "export2",
            }),
        ).toHaveProperty("bundle.downloadUrl");
    });

    it("rejects another user's export before signing any download", async () => {
        await expect(
            getConversationExportStatus({
                db,
                exportSlugId: "export1",
                userId: "00000000-0000-4000-8000-000000000002",
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        expect(mocks.sign).not.toHaveBeenCalled();
    });

    it("rechecks results visibility before signing a previously prepared public bundle", async () => {
        const request = { db, exportSlugId: "export1", userId: USER_ID };
        await primary
            .update(conversationTable)
            .set({ communityResultsVisibility: "while_closed" })
            .where(eq(conversationTable.slugId, "convo01"));
        expect(await getConversationExportStatus(request)).not.toHaveProperty(
            "bundle",
        );
        expect(mocks.sign).not.toHaveBeenCalled();
        await primary
            .update(conversationTable)
            .set({ isClosed: true })
            .where(eq(conversationTable.slugId, "convo01"));
        expect(await getConversationExportStatus(request)).toHaveProperty(
            "bundle.downloadUrl",
        );
    });

    it("withholds the owner download after permission is revoked", async () => {
        await primary
            .update(conversationExportArtifactTable)
            .set({ audience: "owner" });
        mocks.access.mockResolvedValue("owner");
        const statusParams = { db, exportSlugId: "export1", userId: USER_ID };
        // A request-to-file grant must match the artifact even if the viewer is an owner.
        expect(
            await getConversationExportStatus(statusParams),
        ).not.toHaveProperty("bundle");
        expect(mocks.sign).not.toHaveBeenCalled();
        await primary
            .update(conversationExportRequestFileTable)
            .set({ audience: "owner" });
        const ownerStatus = await getConversationExportStatus({
            db,
            exportSlugId: "export1",
            userId: USER_ID,
        });
        if (ownerStatus.status !== "completed")
            throw new Error("Expected completed owner export");
        expect(ownerStatus.bundle).toBeDefined();

        mocks.access.mockResolvedValue("public");
        mocks.sign.mockClear();
        expect(
            await getConversationExportStatus({
                db,
                exportSlugId: "export1",
                userId: USER_ID,
            }),
        ).toMatchObject({
            status: "completed",
        });
        expect(mocks.sign).not.toHaveBeenCalled();
    });
});
