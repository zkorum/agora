import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { zstdCompressSync } from "node:zlib";
import { pushTestSchema } from "./pushTestSchema.js";
import { and, desc, eq, getTableName, is, sql } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { PgTable, withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import pino from "pino";
import type postgres from "postgres";
import { createTestPostgres } from "./testPostgres.js";
import {
    seedOpinion,
    seedAnalysisSnapshot,
    seedOpinionGroupSpecs,
} from "./fixtures/analysisSnapshot.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../src/shared-backend/schema.js";
import {
    getClosedVoteWithdrawalStatus,
    readClosedVoteWithdrawalOutcome,
    withdrawClosedVotes,
} from "../src/service/closedVoteWithdrawal.js";
import { zodSSEConversationAnalysisUpdatedData } from "../src/shared/types/sse.js";
import { setClosedAnalysisInputMode } from "../src/service/closedAnalysisSelection.js";
import { readActivitySurveyReport } from "../src/service/activitySurveyReport.js";
import { analysisCheckpointSlugId } from "../src/service/analysisCheckpointSlugId.js";
import { getDiscoverRoutingSnapshotId } from "../src/service/opinionGroupAnalysis.js";
import { getFilteredUserComments } from "../src/service/user.js";
import {
    fetchModerationReportByCommentSlugId,
    moderateByCommentSlugId,
} from "../src/service/moderation.js";
import {
    fetchSurveyAggregatedResults,
    setSurveyConfigForConversation,
    withdrawSurveyResponse,
} from "../src/service/survey.js";
import { getActiveSurveyConfigRecord } from "../src/service/surveyParticipation.js";
import { scheduleAnalysisUpdate } from "../src/shared-backend/analysisScheduler.js";

const runFile = promisify(execFile);

function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing Polis retention fixture");
    return row;
}

function splitRow<T extends { id: number }>({ id, ...values }: T) {
    return { id, values };
}

describe("complete retained Polis evidence contracts", () => {
    const pg = createTestPostgres("polis_retention");
    const log = pino({ enabled: false });
    let dsn: string;
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    beforeAll(async () => {
        const { client: sqlClient, connection } = await pg.start({
            onnotice: () => undefined,
        });
        client = sqlClient;
        dsn = `postgresql+psycopg://postgres:postgres@${connection.host}:${String(connection.port)}/${connection.database}`;
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
        } finally {
            await pool.end();
        }
        await db.transaction(async (tx) => {
            for (const source of [
                "../scripts/prepare-polis-retention-contract.sql",
                "../scripts/prepare-retained-participant-eligibility-contract.sql",
                "../database/flyway/V0120.8__bind_survey_choices_to_captured_inputs.sql",
            ]) {
                await tx.execute(
                    sql.raw(
                        await readFile(
                            new URL(source, import.meta.url),
                            "utf8",
                        ),
                    ),
                );
            }
        });
    }, 120_000);
    beforeEach(async () => {
        const tables = Object.values(schema)
            .filter((value) => is(value, PgTable))
            .map((table) => `"${getTableName(table)}"`);
        await client.unsafe(
            `TRUNCATE ${tables.join(", ")} RESTART IDENTITY CASCADE`,
        );
    });
    afterAll(pg.stop);

    async function runPython({
        script,
        env,
    }: {
        script: string;
        env?: NodeJS.ProcessEnv;
    }) {
        await runFile("uv", ["run", "python", "-c", script], {
            cwd: new URL("../../shared-analysis-worker/", import.meta.url),
            env: {
                ...process.env,
                ...env,
                AGORA_TEST_POSTGRES_DSN: dsn,
            },
            timeout: 30_000,
        });
    }

    async function seedComplete({
        sourceVoteCount = 2,
        sourceParticipantCount = 2,
    }: {
        sourceVoteCount?: number;
        sourceParticipantCount?: number;
    } = {}) {
        const users = [randomUUID(), randomUUID()];
        await db.insert(schema.userTable).values(
            users.map((id, index) => ({
                id,
                username: `voter-${String(index)}`,
            })),
        );
        const [project] = await db
            .insert(schema.projectTable)
            .values({
                slug: "retain",
                title: "Retention",
                directoryVisibility: "listed",
            })
            .returning();
        const [config] = await db
            .insert(schema.polisConversationConfigTable)
            .values({ analysisDataGeneration: 2 })
            .returning();
        const [conversation] = await db
            .insert(schema.conversationTable)
            .values({
                slugId: "polis001",
                projectId: project.id,
                polisConfigId: config.id,
                conversationType: "polis",
            })
            .returning();
        const complete = await capture({
            conversationId: conversation.id,
            participantCount: 2,
            opinionCount: 2,
            encodePayload: true,
        });
        await db.insert(schema.analysisInputParticipantEligibilityTable).values(
            users.map((userId, participantIndex) => ({
                inputSnapshotId: complete.id,
                participantIndex,
                userId,
            })),
        );
        await certify({
            inputId: complete.id,
            baselineId: complete.id,
            conversationId: conversation.id,
            indices: [0, 1],
            sourceVoteCount,
            sourceParticipantCount,
        });
        return { conversation, complete, users };
    }

    async function seedProjection(counts?: Parameters<typeof seedComplete>[0]) {
        const { conversation, complete, users } = await seedComplete(counts);
        const effective = await capture({
            conversationId: conversation.id,
            participantCount: 1,
            opinionCount: 1,
        });
        await db
            .insert(schema.analysisInputParticipantEligibilityTable)
            .values({
                inputSnapshotId: effective.id,
                participantIndex: 0,
                userId: users[1],
            });
        const projection = {
            inputId: effective.id,
            baselineId: complete.id,
            conversationId: conversation.id,
            indices: [1],
            ...counts,
        };
        return { conversation, complete, effective, projection };
    }

    async function capture({
        conversationId,
        participantCount,
        opinionCount,
        payloadVersion = 2,
        dataGeneration = 2,
        encodePayload = false,
    }: {
        conversationId: number;
        participantCount: number;
        opinionCount: number;
        payloadVersion?: number;
        dataGeneration?: number;
        encodePayload?: boolean;
    }) {
        const rawPayload = encodePayload
            ? Buffer.from(
                  JSON.stringify({
                      schema_version: 2,
                      conversation_id: conversationId,
                      data_generation: dataGeneration,
                      opinion_count: opinionCount,
                      participant_count: participantCount,
                      opinions: Array.from(
                          { length: opinionCount },
                          (_, index) => ({
                              opinion_id: index + 1,
                              opinion_content_id: index + 1,
                          }),
                      ),
                      votes: Array.from(
                          { length: participantCount },
                          (_, index) => ({
                              participant_index: index,
                              opinion_index: index % opinionCount,
                              vote: 1,
                          }),
                      ),
                  }),
              )
            : undefined;
        return first(
            await db
                .insert(schema.analysisInputSnapshotTable)
                .values({
                    conversationId,
                    dataGeneration,
                    inputHash:
                        rawPayload === undefined
                            ? randomUUID().replaceAll("-", "").repeat(2)
                            : createHash("sha256")
                                  .update(rawPayload)
                                  .digest("hex"),
                    payloadVersion,
                    participantCount,
                    opinionCount,
                    voteCount: participantCount,
                    compression: "zstd",
                    payload: (rawPayload === undefined
                        ? Buffer.from("metadata-contract-fixture")
                        : zstdCompressSync(rawPayload)
                    ).toString("base64url"),
                })
                .returning(),
        );
    }

    async function closingFixture() {
        const f = await seedComplete();
        const [content] = await db
            .insert(schema.conversationContentTable)
            .values({
                conversationId: f.conversation.id,
                title: "Closing provenance",
            })
            .returning();
        const parent = first(
            await db
                .update(schema.conversationTable)
                .set({
                    currentContentId: content.id,
                    isClosed: true,
                    closingTargetRevision: 2,
                    closedFinalizedAt: new Date(),
                })
                .where(eq(schema.conversationTable.id, f.conversation.id))
                .returning(),
        );
        const [spec] = await seedOpinionGroupSpecs({
            db,
            keys: ["close-spec"],
        });
        const { snapshot, view } = await seedAnalysisSnapshot({
            db,
            input: f.complete,
            opinionGroupSpecId: spec.id,
            conversationContentId: content.id,
            isClosed: true,
        });
        await db
            .insert(schema.conversationViewSnapshotCheckpointReasonTable)
            .values({
                conversationViewSnapshotId: view.id,
                conversationId: parent.id,
                opinionGroupSpecId: spec.id,
                reason: "conversation_closed",
            });
        if (parent.closedFinalizedAt === null)
            throw new Error("Missing finalized fixture");
        const closeValues = {
            conversationId: parent.id,
            closeEpoch: parent.voteBufferEpoch,
            sourceRevision: 2,
            finalizedAt: parent.closedFinalizedAt,
        };
        return {
            parent,
            closeValues,
            view,
            snapshot,
            spec,
            users: f.users,
            contentId: content.id,
        };
    }

    async function bindInitialClose({
        fixture: f,
        database = db,
    }: {
        fixture: Awaited<ReturnType<typeof closingFixture>>;
        database?: PostgresJsDatabase;
    }) {
        const close = first(
            await database
                .insert(schema.conversationAnalysisCloseTable)
                .values(f.closeValues)
                .returning(),
        );
        const refs = first(
            await database
                .insert(schema.polisAnalysisCloseTable)
                .values({
                    closeId: close.id,
                    conversationId: f.parent.id,
                    opinionGroupSpecId: f.spec.id,
                    originalViewSnapshotId: f.view.id,
                })
                .returning(),
        );
        return { close, refs };
    }

    it.each(["visible", "moved"])("invalidates Live inputs after survey withdrawal with a %s statement", async (visibility) => {
        const f = await closingFixture();
        const { close } = await bindInitialClose({ fixture: f });
        const conversationId = f.parent.id;
        const conversationSlugId = f.parent.slugId;
        const participantId = first(f.users);
        const now = new Date();
        await db
            .update(schema.conversationTable)
            .set({ participationMode: "guest" })
            .where(eq(schema.conversationTable.id, conversationId));
        await db.insert(schema.deviceTable).values({
            didWrite: "did:test:withdraw",
            userId: participantId,
            userAgent: "Vitest",
            sessionExpiry: new Date(now.getTime() + 60_000),
        });
        await db.transaction(async (tx) => {
            await setSurveyConfigForConversation({
                db: tx,
                conversationSlugId,
                conversationId,
                now,
                surveyConfig: {
                    questions: [
                        {
                            questionType: "choice",
                            choiceDisplay: "list",
                            displayOrder: 0,
                            questionText: "Choose an option",
                            isRequired: false,
                            isPublicAggregateSuppressionEnabled: false,
                            constraints: {
                                type: "choice",
                                minSelections: 1,
                                maxSelections: 1,
                            },
                            options: [
                                {
                                    optionText: "Yes",
                                    displayOrder: 0,
                                },
                                {
                                    optionText: "No",
                                    displayOrder: 1,
                                },
                            ],
                        },
                    ],
                },
                sourceLanguageMetadata: {
                    sourceLanguageCode: null,
                    sourceLanguageConfidence: null,
                    sourceLanguageProvider: null,
                    sourceRawLanguageCode: null,
                },
            });
        });
        const survey = await getActiveSurveyConfigRecord({
            db,
            conversationId,
        });
        if (survey === undefined) throw new Error("Missing survey fixture");
        const question = first(survey.questions);
        const [response] = await db
            .insert(schema.surveyResponseTable)
            .values({ participantId, conversationId, completedAt: now })
            .returning();
        const [answer] = await db
            .insert(schema.surveyAnswerTable)
            .values({
                surveyResponseId: response.id,
                surveyQuestionId: question.id,
                answeredQuestionSemanticVersion:
                    question.currentSemanticVersion,
                conversationId,
            })
            .returning();
        await db.insert(schema.surveyAnswerOptionTable).values({
            surveyAnswerId: answer.id,
            surveyQuestionId: question.id,
            surveyQuestionOptionId: first(question.options).id,
        });
        const { opinionId, opinionContentId } = await seedOpinion({
            db,
            conversationId,
            conversationContentId: f.contentId,
            authorId: participantId,
            slugId: "withdraw",
            content: "A statement",
        });
        const [vote] = await db
            .insert(schema.voteTable)
            .values({
                authorId: participantId,
                opinionId,
            })
            .returning();
        const [voteContent] = await db
            .insert(schema.voteContentTable)
            .values({
                voteId: vote.id,
                opinionContentId,
                vote: "agree",
            })
            .returning();
        await db
            .update(schema.voteTable)
            .set({ currentContentId: voteContent.id })
            .where(eq(schema.voteTable.id, vote.id));
        if (visibility === "moved") {
            await db.insert(schema.opinionModerationTable).values({
                opinionId,
                moderationAction: "move",
                moderationReason: "other",
            });
        }

        expect(
            await withdrawSurveyResponse({
                db,
                conversationSlugId,
                didWrite: "did:test:withdraw",
                userAgent: "Vitest",
                now,
                currentDisplayLanguage: "en",
                skipEmailUpdateConsent: true,
                getEmailUpdateOnboardingAction: () =>
                    Promise.resolve(undefined),
            }),
        ).toMatchObject({ success: true });

        expect(
            await db.select().from(schema.conversationAnalysisCloseTable),
        ).toEqual([close]);
        expect(
            await db.select().from(schema.polisConversationConfigTable),
        ).toMatchObject([
            { analysisDataGeneration: 3, analysisInvalidationGeneration: 3 },
        ]);
        expect(await db.select().from(schema.voteTable)).toMatchObject([
            { id: vote.id, currentContentId: voteContent.id },
        ]);
        expect(
            await db
                .select()
                .from(schema.analysisInputParticipantEligibilityTable),
        ).toContainEqual(
            expect.objectContaining({
                inputSnapshotId: f.snapshot.inputSnapshotId,
                userId: participantId,
            }),
        );
        expect(
            await db.select().from(schema.polisAnalysisCloseGenerationTable),
        ).toEqual([]);

        const owner = { db, conversationSlugId, userId: participantId };
        const other = await seedOpinion({
            db,
            conversationId,
            conversationContentId: f.contentId,
            authorId: participantId,
            slugId: "keepvote",
            content: "Another statement",
        });
        const [kept] = await db
            .insert(schema.voteTable)
            .values({
                authorId: participantId,
                opinionId: other.opinionId,
            })
            .returning();
        const [keptContent] = await db
            .insert(schema.voteContentTable)
            .values({
                voteId: kept.id,
                opinionContentId: other.opinionContentId,
                vote: "pass",
            })
            .returning();
        await db
            .update(schema.voteTable)
            .set({ currentContentId: keptContent.id })
            .where(eq(schema.voteTable.id, kept.id));
        await expect(getClosedVoteWithdrawalStatus(owner)).resolves.toEqual({
            available: true,
            closeEpoch: close.closeEpoch,
        });
        const withdrawal = {
            db,
            userId: participantId,
            didWrite: "did:test:withdraw",
            now,
            request: {
                conversationSlugId,
                expectedViewerId: participantId,
                closeEpoch: close.closeEpoch,
                target: { kind: "mapping" as const, opinionSlugId: "withdraw" },
            },
        };
        await expect(
            withdrawClosedVotes({
                ...withdrawal,
                request: {
                    conversationSlugId,
                    expectedViewerId: participantId,
                    closeEpoch: close.closeEpoch,
                },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        await expect(
            withdrawClosedVotes({
                ...withdrawal,
                request: { ...withdrawal.request, closeEpoch: randomUUID() },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        await expect(
            readClosedVoteWithdrawalOutcome(withdrawal),
        ).resolves.toEqual({ withdrawn: false });
        await expect(withdrawClosedVotes(withdrawal)).resolves.toEqual({
            success: true,
        });
        await expect(
            readClosedVoteWithdrawalOutcome(withdrawal),
        ).resolves.toEqual({ withdrawn: true });
        await expect(withdrawClosedVotes(withdrawal)).resolves.toEqual({
            success: true,
        });
        await expect(getClosedVoteWithdrawalStatus(owner)).resolves.toEqual({
            available: true,
            closeEpoch: close.closeEpoch,
        });
        const votes = await db
            .select()
            .from(schema.voteTable)
            .orderBy(schema.voteTable.id);
        expect(votes).toMatchObject([
            { id: vote.id, currentContentId: null },
            { id: kept.id, currentContentId: keptContent.id },
        ]);
        expect(first(votes).withdrawnAt).toBeInstanceOf(Date);
        expect(
            await db.select().from(schema.conversationAnalysisCloseTable),
        ).toEqual([close]);
        expect(
            await db.select().from(schema.polisConversationConfigTable),
        ).toMatchObject([{ analysisDataGeneration: 4 }]);
    });

    it("schedules ordinary Live work without retained evidence and binds only Closing work once evidence exists", async () => {
        const f = await closingFixture();
        const conversationId = f.parent.id;
        const [close] = await db
            .insert(schema.conversationAnalysisCloseTable)
            .values(f.closeValues)
            .returning();
        expect(
            await scheduleAnalysisUpdate({
                db,
                log,
                conversationId,
                moderationChanged: true,
            }),
        ).toMatchObject({ dataGeneration: 3, scheduledSpecCount: 1 });
        const bindings = schema.polisAnalysisCloseGenerationTable;
        expect(await db.select().from(bindings)).toEqual([]);
        await db.insert(schema.polisAnalysisCloseTable).values({
            closeId: close.id,
            conversationId,
            opinionGroupSpecId: f.spec.id,
            originalViewSnapshotId: f.view.id,
        });
        expect(
            await scheduleAnalysisUpdate({
                db,
                log,
                conversationId,
                moderationChanged: true,
            }),
        ).toMatchObject({
            dataGeneration: 5,
            scheduledSpecCount: 2,
        });
        expect(await db.select().from(bindings)).toMatchObject([
            { closeId: close.id, conversationId, dataGeneration: 4 },
        ]);
        expect(await db.select().from(schema.analysisWorkStateTable)).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ usesClosingInputs: false }),
                expect.objectContaining({ usesClosingInputs: true }),
            ]),
        );
        expect(
            first(await db.select().from(schema.conversationTable))
                .closingTargetRevision,
        ).toBe(2);
        expect(
            first(
                await db.select().from(schema.conversationAnalysisCloseTable),
            ),
        ).toMatchObject({
            ...close,
            requestedResultRevision: 4,
            minimumClosingResultRevision: 4,
            selectionRevision: 1,
        });
        await expect(
            db
                .update(bindings)
                .set({ dataGeneration: 6 })
                .where(eq(bindings.closeId, close.id)),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_close_generation_immutable" },
        });
        await expect(
            db.insert(bindings).values({
                closeId: close.id,
                conversationId,
                dataGeneration: 6,
                publishedAt: new Date(),
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_close_generation_initial" },
        });
        const rolledBack = new Error(
            "Roll back the caller's moderation transaction",
        );
        await expect(
            db.transaction(async (tx) => {
                expect(
                    await scheduleAnalysisUpdate({
                        db: tx,
                        log,
                        conversationId,
                        moderationChanged: true,
                    }),
                ).toMatchObject({ dataGeneration: 7 });
                throw rolledBack;
            }),
        ).rejects.toBe(rolledBack);
        expect(
            first(await db.select().from(schema.polisConversationConfigTable))
                .analysisDataGeneration,
        ).toBe(5);
        expect(
            first(
                await db.select().from(schema.conversationAnalysisCloseTable),
            ),
        ).toMatchObject({ requestedResultRevision: 4, selectionRevision: 1 });
        await db
            .update(schema.conversationTable)
            .set({
                isClosed: false,
                closingTargetRevision: null,
                closedFinalizedAt: null,
                voteBufferEpoch: randomUUID(),
            })
            .where(eq(schema.conversationTable.id, conversationId));
        expect(
            await scheduleAnalysisUpdate({
                db,
                log,
                conversationId,
                moderationChanged: true,
            }),
        ).toMatchObject({ dataGeneration: 6, scheduledSpecCount: 1 });
        expect(await db.select().from(bindings)).toHaveLength(1);
    });

    it("certifies an identity-free Closing projection only against its bound close", async () => {
        const f = await closingFixture();
        await bindInitialClose({ fixture: f });
        const conversationId = f.parent.id;
        const baselineId = f.snapshot.inputSnapshotId;
        const dataGeneration = 3;
        const derived = await capture({
            conversationId,
            dataGeneration,
            participantCount: 1,
            opinionCount: 1,
        });
        const certificate = {
            inputId: derived.id,
            baselineId,
            conversationId,
            indices: [1],
        };
        await expect(certify(certificate)).rejects.toMatchObject({
            cause: { constraint_name: "analysis_baseline_scope" },
        });
        expect(
            await scheduleAnalysisUpdate({
                db,
                log,
                conversationId,
                moderationChanged: true,
            }),
        ).toMatchObject({ dataGeneration: dataGeneration + 1 });

        // A different complete capture in the same conversation and source revision
        // is not evidence from the original close.
        const unrelated = await capture({
            conversationId,
            participantCount: 0,
            opinionCount: 0,
        });
        await certify({
            inputId: unrelated.id,
            baselineId: unrelated.id,
            conversationId,
            indices: [],
        });
        const empty = await capture({
            conversationId,
            dataGeneration,
            participantCount: 0,
            opinionCount: 0,
        });
        await expect(
            certify({
                inputId: empty.id,
                baselineId: unrelated.id,
                conversationId,
                indices: [],
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_closing_baseline_source" },
        });
        await certify(certificate);
        await expect(
            db.insert(schema.analysisInputParticipantEligibilityTable).values({
                inputSnapshotId: derived.id,
                participantIndex: 0,
                userId: f.users[0],
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_closing_input_identity_free" },
        });

        const liveCapture = await capture({
            conversationId,
            dataGeneration: 4,
            participantCount: 1,
            opinionCount: 1,
        });
        await expect(
            certify({ ...certificate, inputId: liveCapture.id }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_baseline_scope" },
        });
    });

    it("keeps Closing work current when ordinary Live inputs change", async () => {
        const f = await closingFixture();
        const { close } = await bindInitialClose({ fixture: f });
        const conversationId = f.parent.id;
        const table = schema.conversationAnalysisCloseTable;
        const readClose = async () => first(await db.select().from(table));

        expect(
            await scheduleAnalysisUpdate({
                db,
                log,
                conversationId,
            }),
        ).toMatchObject({ dataGeneration: 3, scheduledSpecCount: 1 });
        expect(await readClose()).toMatchObject({
            minimumClosingResultRevision: 0,
            requestedResultRevision: null,
            servedResultRevision: null,
        });
        expect(
            await scheduleAnalysisUpdate({
                db,
                log,
                conversationId,
                moderationChanged: true,
            }),
        ).toMatchObject({ dataGeneration: 5, scheduledSpecCount: 2 });
        expect(await readClose()).toMatchObject({
            minimumClosingResultRevision: 4,
            requestedResultRevision: 4,
            servedResultRevision: null,
        });

        await db
            .update(table)
            .set({ selectedInputMode: "live" })
            .where(eq(table.id, close.id));
        expect(
            await scheduleAnalysisUpdate({
                db,
                log,
                conversationId,
            }),
        ).toMatchObject({ dataGeneration: 6, scheduledSpecCount: 1 });
        expect(await readClose()).toMatchObject({
            minimumClosingResultRevision: 4,
            requestedResultRevision: 6,
            servedResultRevision: null,
        });
    });

    async function grantProjectManager({
        projectId,
        userId,
    }: {
        projectId: number;
        userId: string;
    }) {
        const [organization] = await db
            .insert(schema.organizationTable)
            .values({
                slug: "facilitators",
                displayName: "Facilitators",
                defaultLanguageCode: "en",
                isFullImagePath: false,
                directoryVisibility: "listed",
            })
            .returning();
        await db.insert(schema.organizationMembershipTable).values({
            role: "manager",
            organizationId: organization.id,
            userId,
        });
        await db.insert(schema.projectOrganizationOwnershipTable).values({
            projectId,
            organizationId: organization.id,
        });
    }

    it("reads profile counts from the published view when the replica has not received it yet", async () => {
        await db.transaction(
            async (staleReader) => {
                expect(
                    await staleReader
                        .select({ id: schema.conversationViewSnapshotTable.id })
                        .from(schema.conversationViewSnapshotTable),
                ).toEqual([]);
                const f = await closingFixture();
                const [authorId] = f.users;
                await grantProjectManager({
                    projectId: f.parent.projectId,
                    userId: authorId,
                });
                const { opinionId, opinionContentId } = await seedOpinion({
                    db,
                    conversationId: f.parent.id,
                    conversationContentId: f.contentId,
                    authorId,
                    slugId: "opinion1",
                    content: "Published",
                });
                await db.insert(schema.analysisSnapshotOpinionTable).values({
                    analysisSnapshotId: f.snapshot.id,
                    opinionId,
                    opinionContentId,
                    localOpinionIndex: 0,
                    numAgrees: 1,
                    numDisagrees: 1,
                });
                await expect(
                    getFilteredUserComments({
                        db: withReplicas(db, [staleReader]),
                        userId: authorId,
                        limit: 10,
                        baseImageServiceUrl: "https://example.org/",
                    }),
                ).resolves.toMatchObject([
                    {
                        opinionItem: {
                            numAgrees: 1,
                            numDisagrees: 1,
                            numPasses: 0,
                            numParticipants: 2,
                        },
                        conversationData: {
                            metadata: { conversationViewSnapshotId: f.view.id },
                        },
                    },
                ]);
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    });

    it("keeps a moved Mapping decision readable but restricts a hidden reason immediately while closed", async () => {
        const f = await closingFixture();
        await bindInitialClose({ fixture: f });
        const [manager, moderator] = f.users;
        const authorId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: authorId, username: "statement-author" });
        await grantProjectManager({
            projectId: f.parent.projectId,
            userId: manager,
        });
        await db
            .update(schema.userTable)
            .set({ isSiteModerator: true })
            .where(eq(schema.userTable.id, moderator));
        const { slugId: commentSlugId } = await seedOpinion({
            db,
            conversationId: f.parent.id,
            conversationContentId: f.contentId,
            authorId,
            slugId: "opinion1",
            content: "Original",
        });
        const read = (userId: string) =>
            fetchModerationReportByCommentSlugId({
                db,
                commentSlugId,
                userId,
            });
        const request = {
            db,
            commentSlugId,
            moderationReason: "other" as const,
        };
        await moderateByCommentSlugId({
            ...request,
            userId: manager,
            moderationAction: "move",
            moderationExplanation: "Moved reason",
        });
        await expect(read(manager)).resolves.toMatchObject({
            action: "move",
            explanation: "Moved reason",
        });
        const readProfile = () =>
            getFilteredUserComments({
                db,
                userId: authorId,
                limit: 10,
                baseImageServiceUrl: "https://example.org/",
            });
        await expect(readProfile()).resolves.toMatchObject([
            {
                opinionItem: {
                    opinion: "Original",
                    moderation: { action: "move" },
                },
            },
        ]);
        await expect(
            moderateByCommentSlugId({
                ...request,
                userId: manager,
                moderationAction: "hide",
                moderationExplanation: "Denied",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await moderateByCommentSlugId({
            ...request,
            userId: moderator,
            moderationAction: "hide",
            moderationExplanation: "Restricted reason",
        });
        await expect(read(manager)).resolves.toEqual({ status: "unmoderated" });
        await expect(read(moderator)).resolves.toMatchObject({
            action: "hide",
            explanation: "Restricted reason",
        });
        await expect(readProfile()).resolves.toEqual([]);
    });

    it("switches to ready Live immediately and reuses pending Live work across repeated switches", async () => {
        const f = await closingFixture();
        const { close } = await bindInitialClose({ fixture: f });
        const [actor, outsider] = f.users;
        await grantProjectManager({
            projectId: f.parent.projectId,
            userId: actor,
        });
        const selectMode = {
            db,
            request: {
                conversationSlugId: f.parent.slugId,
                closeId: close.id,
                selectionRevision: 0,
                inputMode: "live",
            },
            userId: actor,
        } satisfies Parameters<typeof setClosedAnalysisInputMode>[0];
        await expect(
            setClosedAnalysisInputMode({ ...selectMode, userId: outsider }),
        ).rejects.toMatchObject({ statusCode: 403 });
        const table = schema.conversationAnalysisCloseTable;
        const readClose = async () => first(await db.select().from(table));
        const switchTo = async ({
            inputMode,
            selectionRevision,
        }: Pick<
            Parameters<typeof setClosedAnalysisInputMode>[0]["request"],
            "inputMode" | "selectionRevision"
        >) =>
            await setClosedAnalysisInputMode({
                ...selectMode,
                request: {
                    ...selectMode.request,
                    inputMode,
                    selectionRevision,
                },
            });
        await expect(
            setClosedAnalysisInputMode(selectMode),
        ).resolves.toMatchObject({
            selectionRevision: 1,
        });
        expect(await readClose()).toMatchObject({
            servedInputMode: "live",
            servedResultRevision: close.sourceRevision,
        });
        await switchTo({ inputMode: "closing", selectionRevision: 1 });
        const live = await scheduleAnalysisUpdate({
            db,
            log,
            conversationId: f.parent.id,
        });
        const repeated = await Promise.all([
            switchTo({ inputMode: "live", selectionRevision: 2 }),
            switchTo({ inputMode: "live", selectionRevision: 2 }),
        ]);
        expect(repeated.map((value) => value.selectionRevision)).toEqual([
            3, 3,
        ]);
        expect(await readClose()).toMatchObject({
            selectedInputMode: "live",
            requestedResultRevision: live.dataGeneration,
            servedInputMode: "closing",
            servedResultRevision: null,
        });
        await expect(
            switchTo({ inputMode: "closing", selectionRevision: 2 }),
        ).rejects.toMatchObject({ statusCode: 409 });
        await expect(
            switchTo({ inputMode: "closing", selectionRevision: 3 }),
        ).resolves.toMatchObject({ selectionRevision: 4 });
        expect(await readClose()).toMatchObject({
            selectedInputMode: "closing",
            servedInputMode: "closing",
            requestedResultRevision: null,
            servedResultRevision: null,
        });
        await expect(
            switchTo({ inputMode: "live", selectionRevision: 4 }),
        ).resolves.toMatchObject({ selectionRevision: 5 });
        expect(await readClose()).toMatchObject({
            selectedInputMode: "live",
            requestedResultRevision: live.dataGeneration,
            servedInputMode: "closing",
        });
        expect(
            await db.select().from(schema.polisAnalysisCloseGenerationTable),
        ).toEqual([]);
        expect(
            await db.select().from(schema.polisConversationConfigTable),
        ).toMatchObject([{ analysisDataGeneration: live.dataGeneration }]);
    });

    async function bindSecondSpec({
        fixture: f,
        closeId,
    }: {
        fixture: Awaited<ReturnType<typeof closingFixture>>;
        closeId: number;
    }) {
        const conversationId = f.parent.id;
        const [secondSpec] = await db
            .insert(schema.opinionGroupSpecTable)
            .values({ ...splitRow(f.spec).values, key: "second-close-spec" })
            .returning();
        const result = {
            conversationId,
            analysisSnapshotId: f.snapshot.id,
            opinionGroupSpecId: secondSpec.id,
            outcome: "success",
        } satisfies typeof schema.analysisSnapshotResultTable.$inferInsert;
        await db.insert(schema.analysisSnapshotResultTable).values(result);
        const [secondView] = await db
            .insert(schema.conversationViewSnapshotTable)
            .values({
                ...splitRow(f.view).values,
                opinionGroupSpecId: secondSpec.id,
            })
            .returning();
        await db
            .insert(schema.conversationViewSnapshotCheckpointReasonTable)
            .values({
                conversationViewSnapshotId: secondView.id,
                conversationId,
                opinionGroupSpecId: secondSpec.id,
                reason: "conversation_closed",
            });
        await db.insert(schema.polisAnalysisCloseTable).values({
            closeId,
            conversationId,
            opinionGroupSpecId: secondSpec.id,
            originalViewSnapshotId: secondView.id,
        });
        return secondSpec;
    }

    async function seedSurveyCandidate({
        conversationId,
        snapshotResultId,
        opinionGroupVariantId,
    }: {
        conversationId: number;
        snapshotResultId: number;
        opinionGroupVariantId: number;
    }) {
        const [scope] = await db
            .insert(schema.opinionGroupLineageScopeTable)
            .values({ conversationId, opinionGroupVariantId })
            .returning();
        const [candidate] = await db
            .insert(schema.opinionGroupCandidateTable)
            .values({
                snapshotResultId,
                opinionGroupVariantId,
                scopeId: scope.id,
                outcome: "success",
            })
            .returning();
        await db.insert(schema.opinionGroupCandidateAssessmentTable).values({
            candidateId: candidate.id,
            selectionScore: 0.5,
        });
        return candidate;
    }

    it("routes Discover on a reopened activity only once a scored group set is complete", async () => {
        const f = await closingFixture();
        const conversationId = f.parent.id;
        await db
            .update(schema.conversationTable)
            .set({
                isClosed: false,
                closedFinalizedAt: null,
                closingTargetRevision: null,
                voteBufferEpoch: randomUUID(),
            })
            .where(eq(schema.conversationTable.id, conversationId));
        const [variant] = await db
            .insert(schema.opinionGroupVariantTable)
            .values({ opinionGroupSpecId: f.spec.id, groupCount: 2 })
            .returning();
        const [result] = await db
            .select()
            .from(schema.analysisSnapshotResultTable)
            .where(
                eq(
                    schema.analysisSnapshotResultTable.analysisSnapshotId,
                    f.snapshot.id,
                ),
            );
        const candidate = await seedSurveyCandidate({
            conversationId,
            snapshotResultId: result.id,
            opinionGroupVariantId: variant.id,
        });
        const group = {
            candidateId: candidate.id,
            scopeId: candidate.scopeId,
            numUsers: 1,
        };
        const route = () =>
            getDiscoverRoutingSnapshotId({ db, conversationId });
        await db
            .insert(schema.opinionGroupTable)
            .values({ ...group, key: "0", externalId: 0 });
        expect(await route()).toBeUndefined();
        await db
            .insert(schema.opinionGroupTable)
            .values({ ...group, key: "1", externalId: 1 });
        expect(await route()).toBe(f.snapshot.id);
    });

    async function seedFrozenSurvey({
        fixture: f,
        opinionGroupVariantId,
        retainsSurveyChoices,
    }: {
        fixture: Awaited<ReturnType<typeof closingFixture>>;
        opinionGroupVariantId: number;
        retainsSurveyChoices: boolean;
    }) {
        const conversationId = f.parent.id;
        const [config] = await db
            .insert(schema.surveyConfigTable)
            .values({ conversationId })
            .returning();
        let source:
            | typeof schema.surveyChoiceCaptureSourceTable.$inferSelect
            | undefined;
        if (retainsSurveyChoices) {
            const [capture] = await db
                .insert(schema.surveyChoiceCaptureTable)
                .values({
                    conversationId,
                    mappingInputSnapshotId: f.snapshot.inputSnapshotId,
                })
                .returning();
            source = first(
                await db
                    .insert(schema.surveyChoiceCaptureSourceTable)
                    .values({
                        captureId: capture.id,
                        surveyConfigId: config.id,
                        surveyConfigRevision: config.currentRevision,
                    })
                    .returning(),
            );
        }
        const [aggregate] = await db
            .insert(schema.surveyAggregateSnapshotTable)
            .values({
                conversationId,
                analysisSnapshotId: f.snapshot.id,
                surveyChoiceCaptureId: source?.captureId,
                surveyConfigId: config.id,
                surveyConfigRevision: config.currentRevision,
                suppressionThreshold: 5,
            })
            .returning();
        const [question] = await db
            .insert(schema.surveyAggregateQuestionTable)
            .values({
                surveyAggregateSnapshotId: source ? null : aggregate.id,
                captureId: source?.captureId,
                sourceId: source?.id,
                questionSlugId: "question",
                questionOrder: 0,
                questionType: "choice",
                questionText: "Where do you live?",
                isRequired: false,
                questionSemanticVersion: 1,
            })
            .returning();
        const [option] = await db
            .insert(schema.surveyAggregateOptionTable)
            .values({
                surveyAggregateQuestionId: question.id,
                optionSlugId: "option01",
                optionOrder: 0,
                optionText: "In town",
            })
            .returning();
        if (source) {
            await db.insert(schema.analysisSurveyChoiceCaptureTable).values({
                surveyAggregateSnapshotId: aggregate.id,
                baselineInputSnapshotId: f.snapshot.inputSnapshotId,
            });
            await db.insert(schema.surveyChoiceSelectionTable).values({
                captureId: source.captureId,
                questionId: question.id,
                participantIndex: 1,
                optionId: option.id,
            });
        }
        await db
            .update(schema.surveyConfigTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.surveyConfigTable.id, config.id));
        const result = first(
            await db
                .select({ id: schema.analysisSnapshotResultTable.id })
                .from(schema.analysisSnapshotResultTable)
                .where(
                    eq(
                        schema.analysisSnapshotResultTable.opinionGroupSpecId,
                        f.spec.id,
                    ),
                ),
        );
        const candidate = await seedSurveyCandidate({
            conversationId,
            snapshotResultId: result.id,
            opinionGroupVariantId,
        });
        const [group] = await db
            .insert(schema.opinionGroupTable)
            .values({
                candidateId: candidate.id,
                scopeId: candidate.scopeId,
                key: "0",
                externalId: 0,
                numUsers: 1,
            })
            .returning();
        const row = {
            surveyAggregateSnapshotId: aggregate.id,
            surveyAggregateQuestionId: question.id,
            surveyAggregateOptionId: option.id,
            isSuppressed: false,
        };
        await db.insert(schema.surveyAggregateResultTable).values([
            { ...row, scope: "overall", suppressedCount: 1, fullCount: 1 },
            {
                ...row,
                scope: "opinion_group",
                candidateId: candidate.id,
                groupId: group.id,
                suppressedCount: 1,
                fullCount: 1,
            },
        ]);
        return {
            aggregateId: aggregate.id,
            surveyConfigId: config.id,
            candidateId: candidate.id,
            group,
            snapshotResultId: result.id,
            row,
        };
    }

    it("follows the served Mapping survey back to an older result while the closing checkpoint stays readable", async () => {
        const f = await closingFixture();
        const [variant] = await db
            .insert(schema.opinionGroupVariantTable)
            .values({ opinionGroupSpecId: f.spec.id, groupCount: 2 })
            .returning();
        const saved = await seedFrozenSurvey({
            fixture: f,
            opinionGroupVariantId: variant.id,
            retainsSurveyChoices: true,
        });
        const view = schema.conversationViewSnapshotTable;
        await db
            .update(view)
            .set({ surveyAggregateSnapshotId: saved.aggregateId })
            .where(eq(view.id, f.view.id));
        const { close } = await bindInitialClose({ fixture: f });
        await db.insert(view).values({
            ...splitRow(f.view).values,
            surveyAggregateSnapshotId: null,
        });

        const request = {
            db,
            conversationSlugId: f.parent.slugId,
            displayLanguage: "en",
            audience: { kind: "participant" },
        } satisfies Parameters<typeof readActivitySurveyReport>[0];
        const checkpointSlugId = analysisCheckpointSlugId({
            method: "mapping",
            conversationSlugId: f.parent.slugId,
            snapshotId: f.view.id,
        });
        const [userId] = f.users;
        await grantProjectManager({ projectId: f.parent.projectId, userId });
        const selection = {
            conversationSlugId: f.parent.slugId,
            closeId: close.id,
        };
        const live = await setClosedAnalysisInputMode({
            db,
            userId,
            request: { ...selection, inputMode: "live", selectionRevision: 0 },
        });
        await expect(readActivitySurveyReport(request)).resolves.toMatchObject({
            kind: "report",
            hasSurvey: false,
            rows: [],
        });
        const checkpoint = await readActivitySurveyReport({
            ...request,
            mapping: { checkpointSlugId },
        });
        expect(checkpoint).toMatchObject({
            kind: "report",
            hasSurvey: true,
            rows: [{ scope: "overall", count: 1 }],
        });
        await setClosedAnalysisInputMode({
            db,
            userId,
            request: {
                ...selection,
                inputMode: "closing",
                selectionRevision: live.selectionRevision,
            },
        });
        if (checkpoint.kind !== "report")
            throw new Error("Missing closing survey");
        await expect(readActivitySurveyReport(request)).resolves.toMatchObject({
            kind: "report",
            hasSurvey: true,
            surveyFrame: checkpoint.surveyFrame,
            rows: checkpoint.rows,
        });
    });

    it("withholds protected groups when subtraction exposes an ungrouped answer", async () => {
        const f = await closingFixture();
        const [variant] = await db
            .insert(schema.opinionGroupVariantTable)
            .values({ opinionGroupSpecId: f.spec.id, groupCount: 2 })
            .returning();
        const saved = await seedFrozenSurvey({
            fixture: f,
            opinionGroupVariantId: variant.id,
            retainsSurveyChoices: false,
        });
        const [other] = await db
            .insert(schema.opinionGroupTable)
            .values({
                ...splitRow(saved.group).values,
                key: "1",
                externalId: 1,
            })
            .returning();
        const result = schema.surveyAggregateResultTable;
        const question = schema.surveyAggregateQuestionTable;
        await db
            .update(question)
            .set({ isPublicAggregateSuppressionEnabled: true })
            .where(eq(question.id, saved.row.surveyAggregateQuestionId));
        await db
            .update(result)
            .set({ fullCount: 5, suppressedCount: 5, respondentCount: 5 })
            .where(eq(result.groupId, saved.group.id));
        await db.insert(result).values({
            ...saved.row,
            scope: "opinion_group",
            candidateId: saved.candidateId,
            groupId: other.id,
            fullCount: 5,
            suppressedCount: 5,
            respondentCount: 5,
        });
        await db
            .update(result)
            .set({ fullCount: 11, suppressedCount: 11, respondentCount: 11 })
            .where(
                and(
                    eq(result.surveyAggregateSnapshotId, saved.aggregateId),
                    eq(result.scope, "overall"),
                ),
            );
        await db
            .update(schema.conversationViewSnapshotTable)
            .set({ surveyAggregateSnapshotId: saved.aggregateId })
            .where(eq(schema.conversationViewSnapshotTable.id, f.view.id));
        const read = (accessLevel: "public" | "owner") =>
            fetchSurveyAggregatedResults({
                db,
                conversationSlugId: f.parent.slugId,
                checkpointViewSnapshotId: f.view.id,
                analysisView: "auto",
                displayLanguage: "en",
                accessLevel,
            });
        const rows = (await read("public")).suppressedRows;
        expect(rows.map((r) => r.count)).toEqual([11, undefined, undefined]);
        for (const row of rows.slice(1)) {
            expect(row.suppressionReason).toBe("cluster_deductive_disclosure");
            expect(row.respondentCount).toBeUndefined();
            expect(row.percentage).toBeUndefined();
        }
        expect((await read("owner")).fullRows?.map((r) => r.count)).toEqual([
            11, 5, 5,
        ]);
        await db
            .update(question)
            .set({ isPublicAggregateSuppressionEnabled: false })
            .where(eq(question.id, saved.row.surveyAggregateQuestionId));
        expect(
            (await read("public")).suppressedRows.map((r) => r.count),
        ).toEqual([11, 5, 5]);
    });

    it("keeps a later disclosure restriction when the activity survey is retired", async () => {
        const f = await closingFixture();
        const [variant] = await db
            .insert(schema.opinionGroupVariantTable)
            .values({ opinionGroupSpecId: f.spec.id, groupCount: 2 })
            .returning();
        const saved = await seedFrozenSurvey({
            fixture: f,
            opinionGroupVariantId: variant.id,
            retainsSurveyChoices: false,
        });
        await db.insert(schema.surveyQuestionTable).values({
            conversationId: f.parent.id,
            surveyConfigId: saved.surveyConfigId,
            slugId: "question",
            questionType: "choice",
            displayOrder: 0,
            currentContentId: null,
            isPublicAggregateSuppressionEnabled: true,
        });
        const result = schema.surveyAggregateResultTable;
        await db
            .update(result)
            .set({
                isSuppressed: true,
                suppressionReason: "count_below_threshold",
                suppressedCount: null,
            })
            .where(eq(result.surveyAggregateSnapshotId, saved.aggregateId));
        await db
            .update(schema.conversationViewSnapshotTable)
            .set({ surveyAggregateSnapshotId: saved.aggregateId })
            .where(eq(schema.conversationViewSnapshotTable.id, f.view.id));
        const read = (accessLevel: "public" | "owner") =>
            fetchSurveyAggregatedResults({
                db,
                conversationSlugId: f.parent.slugId,
                checkpointViewSnapshotId: f.view.id,
                analysisView: "auto",
                displayLanguage: "en",
                accessLevel,
            });
        const report = await read("public");
        expect(report.fullRows).toBeUndefined();
        expect(report.suppressedRows.length).toBeGreaterThan(0);
        for (const row of report.suppressedRows) {
            expect(row.isSuppressed).toBe(true);
            expect(row.count).toBeUndefined();
        }
        expect((await read("owner")).fullRows?.[0]?.count).toBe(1);
    });

    it("hides the entire public distribution when a legacy capture protected only one option", async () => {
        const f = await closingFixture();
        const [variant] = await db
            .insert(schema.opinionGroupVariantTable)
            .values({ opinionGroupSpecId: f.spec.id, groupCount: 2 })
            .returning();
        const saved = await seedFrozenSurvey({
            fixture: f,
            opinionGroupVariantId: variant.id,
            retainsSurveyChoices: false,
        });
        const { surveyAggregateQuestionId } = saved.row;
        await db
            .update(schema.surveyAggregateQuestionTable)
            .set({ isPublicAggregateSuppressionEnabled: true })
            .where(
                eq(
                    schema.surveyAggregateQuestionTable.id,
                    surveyAggregateQuestionId,
                ),
            );
        const [option] = await db
            .insert(schema.surveyAggregateOptionTable)
            .values({
                surveyAggregateQuestionId,
                optionSlugId: "option02",
                optionOrder: 1,
                optionText: "Outside town",
            })
            .returning();
        const result = schema.surveyAggregateResultTable;
        await db
            .update(result)
            .set({
                fullCount: 48,
                suppressedCount: 48,
                respondentCount: 50,
                fullPercentage: 96,
                suppressedPercentage: 96,
            })
            .where(
                and(
                    eq(
                        result.surveyAggregateQuestionId,
                        surveyAggregateQuestionId,
                    ),
                    eq(result.scope, "overall"),
                ),
            );
        await db.insert(result).values({
            ...saved.row,
            surveyAggregateOptionId: option.id,
            scope: "overall",
            fullCount: 2,
            respondentCount: 50,
            fullPercentage: 4,
            isSuppressed: true,
            suppressionReason: "count_below_threshold",
        });
        await db
            .update(schema.conversationViewSnapshotTable)
            .set({ surveyAggregateSnapshotId: saved.aggregateId })
            .where(eq(schema.conversationViewSnapshotTable.id, f.view.id));
        const read = {
            db,
            conversationSlugId: f.parent.slugId,
            checkpointViewSnapshotId: f.view.id,
            analysisView: "auto",
            displayLanguage: "en",
        } as const;
        const report = await fetchSurveyAggregatedResults({
            ...read,
            accessLevel: "public",
        });
        expect(report.fullRows).toBeUndefined();
        const overall = report.suppressedRows.filter(
            (row) => row.scope === "overall",
        );
        expect(overall).toHaveLength(2);
        for (const row of overall) {
            expect(row.isSuppressed).toBe(true);
            expect(row.count).toBeUndefined();
            expect(row.percentage).toBeUndefined();
            expect(row.respondentCount).toBeUndefined();
        }
        const owner = await fetchSurveyAggregatedResults({
            ...read,
            accessLevel: "owner",
        });
        expect(
            owner.fullRows?.filter((row) => row.scope === "overall"),
        ).toMatchObject([
            { count: 48, percentage: 96, respondentCount: 50 },
            { count: 2, percentage: 4, respondentCount: 50 },
        ]);
    });

    it.each([
        "same",
        "reordered",
        "different",
        "incomplete",
        "detached",
        "direct",
    ])(
        "reads frozen survey groups only for an exact partition (%s membership)",
        async (membership) => {
            const f = await closingFixture();
            const [legacy, selected] = await db
                .insert(schema.opinionGroupVariantTable)
                .values(
                    [3, 2].map((groupCount) => ({
                        opinionGroupSpecId: f.spec.id,
                        groupCount,
                    })),
                )
                .returning();
            // The release scored a three-group variant with just two groups.
            const saved = await seedFrozenSurvey({
                fixture: f,
                opinionGroupVariantId: legacy.id,
                retainsSurveyChoices: false,
            });
            const [other] = await db
                .insert(schema.opinionGroupTable)
                .values({
                    ...splitRow(saved.group).values,
                    key: "1",
                    externalId: 1,
                })
                .returning();
            await db
                .update(schema.surveyAggregateQuestionTable)
                .set({ isPublicAggregateSuppressionEnabled: true })
                .where(
                    eq(
                        schema.surveyAggregateQuestionTable.id,
                        saved.row.surveyAggregateQuestionId,
                    ),
                );
            await db.insert(schema.surveyAggregateResultTable).values({
                ...saved.row,
                scope: "opinion_group",
                candidateId: saved.candidateId,
                groupId: other.id,
                fullCount: 0,
                isSuppressed: true,
                suppressionReason: "count_below_threshold",
            });
            const candidate = await seedSurveyCandidate({
                conversationId: f.parent.id,
                snapshotResultId: saved.snapshotResultId,
                opinionGroupVariantId: selected.id,
            });
            const [a, b] = await db
                .insert(schema.opinionGroupTable)
                .values(
                    [0, 1].map((externalId) => ({
                        candidateId: candidate.id,
                        scopeId: candidate.scopeId,
                        key: String(externalId),
                        externalId,
                        numUsers: 1,
                    })),
                )
                .returning();
            const [one, two] = f.users;
            const [participant, otherParticipant] = await db
                .insert(schema.conversationParticipantTable)
                .values([
                    { conversationId: f.parent.id },
                    { conversationId: f.parent.id },
                ])
                .returning();
            const detached = { participantId: participant.id };
            const second =
                membership === "reordered" ? { userId: one } : detached;
            await db.insert(schema.opinionGroupUserTable).values([
                {
                    candidateId: saved.candidateId,
                    groupId: saved.group.id,
                    userId: one,
                },
                {
                    candidateId: saved.candidateId,
                    groupId: other.id,
                    ...detached,
                },
                {
                    candidateId: candidate.id,
                    groupId: a.id,
                    ...(membership === "reordered"
                        ? detached
                        : { userId: one }),
                },
            ]);
            if (membership !== "incomplete") {
                await db.insert(schema.opinionGroupUserTable).values({
                    candidateId: candidate.id,
                    groupId: b.id,
                    ...(membership === "different"
                        ? { userId: two }
                        : membership === "detached"
                          ? { participantId: otherParticipant.id }
                          : second),
                });
            }
            if (membership === "direct") {
                await db.insert(schema.surveyAggregateResultTable).values(
                    [a, b].map(
                        (group, index) =>
                            ({
                                ...saved.row,
                                scope: "opinion_group",
                                candidateId: candidate.id,
                                groupId: group.id,
                                fullCount: index,
                                suppressedCount: index,
                            }) satisfies typeof schema.surveyAggregateResultTable.$inferInsert,
                    ),
                );
            }
            await db
                .update(schema.conversationViewSnapshotTable)
                .set({ surveyAggregateSnapshotId: saved.aggregateId })
                .where(eq(schema.conversationViewSnapshotTable.id, f.view.id));
            const read = {
                db,
                conversationSlugId: f.parent.slugId,
                checkpointViewSnapshotId: f.view.id,
                analysisView: "auto",
                displayLanguage: "en",
                accessLevel: "public",
            } satisfies Parameters<typeof fetchSurveyAggregatedResults>[0];
            const report = await fetchSurveyAggregatedResults(read);
            expect(report.source).toMatchObject({ candidateId: candidate.id });
            expect(report.fullRows).toBeUndefined();
            if (membership === "direct") {
                expect(report.suppressedRows.map((row) => row.count)).toEqual([
                    1, 0, 1,
                ]);
                return;
            }
            if (["different", "incomplete", "detached"].includes(membership)) {
                expect(report.suppressedRows).toMatchObject([
                    { scope: "overall", count: 1 },
                ]);
                return;
            }
            const visible = membership === "reordered" ? "1" : "0";
            const hidden = membership === "reordered" ? "0" : "1";
            expect(report.suppressedRows).toHaveLength(3);
            expect(report.suppressedRows).toContainEqual(
                expect.objectContaining({
                    clusterId: visible,
                    clusterLabel: `Group ${visible}`,
                    count: 1,
                }),
            );
            expect(report.suppressedRows).toContainEqual(
                expect.objectContaining({
                    clusterId: hidden,
                    isSuppressed: true,
                    count: undefined,
                }),
            );
            const owner = await fetchSurveyAggregatedResults({
                ...read,
                accessLevel: "owner",
                analysisView: "2",
            });
            expect(
                owner.fullRows?.find((row) => row.clusterId === hidden)?.count,
            ).toBe(0);
            const unavailable = await fetchSurveyAggregatedResults({
                ...read,
                analysisView: "3",
            });
            expect(unavailable.suppressedRows).toMatchObject([
                { scope: "overall" },
            ]);
        },
    );

    it("keeps a pinned capture and accepted generation immutable", async () => {
        const f = await closingFixture();
        const { close } = await bindInitialClose({ fixture: f });
        const conversationId = f.parent.id;
        const secondSpec = await bindSecondSpec({
            fixture: f,
            closeId: close.id,
        });
        const { id: originalViewId, values: viewValues } = splitRow(f.view);
        const slots = schema.polisAnalysisCloseTable;
        const result = {
            conversationId,
            opinionGroupSpecId: f.spec.id,
            analysisSnapshotId: f.snapshot.id,
            outcome: "success",
        } satisfies typeof schema.analysisSnapshotResultTable.$inferInsert;
        await scheduleAnalysisUpdate({
            db,
            log,
            conversationId,
            moderationChanged: true,
        });
        const generations = schema.polisAnalysisCloseGenerationTable;
        const schedule = first(await db.select().from(generations));
        async function certifiedInput() {
            const input = await capture({
                conversationId,
                dataGeneration: schedule.dataGeneration,
                participantCount: 2,
                opinionCount: 2,
            });
            await certify({
                inputId: input.id,
                baselineId: f.snapshot.inputSnapshotId,
                conversationId,
                indices: [0, 1],
            });
            return input;
        }
        const input = await certifiedInput();
        const generationFilter = eq(
            generations.dataGeneration,
            schedule.dataGeneration,
        );
        await db
            .update(generations)
            .set({ inputSnapshotId: input.id })
            .where(generationFilter);
        const [stagedAnalysis] = await db
            .insert(schema.analysisSnapshotTable)
            .values({
                conversationId,
                inputSnapshotId: input.id,
                dataGeneration: schedule.dataGeneration,
                computedAt: new Date(),
            })
            .returning();
        await db.insert(schema.analysisSnapshotResultTable).values(
            [f.spec.id, secondSpec.id].map((opinionGroupSpecId) => ({
                ...result,
                opinionGroupSpecId,
                analysisSnapshotId: stagedAnalysis.id,
            })),
        );
        const replacement = {
            ...viewValues,
            activatedAt: null,
            analysisSnapshotId: stagedAnalysis.id,
            closeReplacementGeneration: schedule.dataGeneration,
        };
        await db.insert(schema.conversationViewSnapshotTable).values({
            ...replacement,
            opinionGroupSpecId: secondSpec.id,
        });
        const publish = async () =>
            await db
                .update(generations)
                .set({ publishedAt: new Date() })
                .where(generationFilter);
        const differentInput = await certifiedInput();
        await expect(
            db
                .update(generations)
                .set({ inputSnapshotId: differentInput.id })
                .where(generationFilter),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_close_publication_immutable" },
        });
        const [differentAnalysis] = await db
            .insert(schema.analysisSnapshotTable)
            .values({
                conversationId,
                inputSnapshotId: differentInput.id,
                dataGeneration: schedule.dataGeneration,
                computedAt: new Date(),
            })
            .returning();
        await db.insert(schema.analysisSnapshotResultTable).values({
            ...result,
            opinionGroupSpecId: f.spec.id,
            analysisSnapshotId: differentAnalysis.id,
        });
        await expect(
            db.insert(schema.conversationViewSnapshotTable).values({
                ...replacement,
                analysisSnapshotId: differentAnalysis.id,
            }),
        ).rejects.toMatchObject({
            cause: {
                constraint_name: "polis_close_replacement_capture",
            },
        });
        expect(
            first(await db.select().from(generations)).publishedAt,
        ).toBeNull();
        await db
            .insert(schema.conversationViewSnapshotTable)
            .values(replacement);
        await publish();
        const publication = first(await db.select().from(generations));
        expect(publication.publishedAt).toBeInstanceOf(Date);
        expect(publication.inputSnapshotId).toBe(input.id);
        expect(
            first(
                await db
                    .select()
                    .from(slots)
                    .where(eq(slots.opinionGroupSpecId, f.spec.id)),
            ).originalViewSnapshotId,
        ).toBe(originalViewId);
        await expect(
            db
                .update(generations)
                .set({ publishedAt: null })
                .where(generationFilter),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_close_publication_immutable" },
        });
    });

    it.runIf(process.env.AGORA_TEST_PYTHON_WORKER === "true").each([
        { inputMode: "closing", retainsSurveyChoices: false },
        { inputMode: "closing", retainsSurveyChoices: true },
        { inputMode: "live", retainsSurveyChoices: false },
    ] as const)(
        "publishes $inputMode after unlinking (retained survey choices: $retainsSurveyChoices)",
        async ({ inputMode, retainsSurveyChoices }) => {
            const original = await closingFixture();
            const [variant] = await db
                .insert(schema.opinionGroupVariantTable)
                .values({
                    opinionGroupSpecId: original.spec.id,
                    groupCount: 2,
                })
                .returning();
            const survey =
                inputMode === "closing"
                    ? await seedFrozenSurvey({
                          fixture: original,
                          opinionGroupVariantId: variant.id,
                          retainsSurveyChoices,
                      })
                    : undefined;
            const f =
                survey === undefined
                    ? original
                    : {
                          ...original,
                          view: first(
                              await db
                                  .update(schema.conversationViewSnapshotTable)
                                  .set({
                                      surveyAggregateSnapshotId:
                                          survey.aggregateId,
                                  })
                                  .where(
                                      eq(
                                          schema.conversationViewSnapshotTable
                                              .id,
                                          original.view.id,
                                      ),
                                  )
                                  .returning(),
                          ),
                      };
            const { close } = await bindInitialClose({ fixture: f });
            const secondSpec = await bindSecondSpec({
                fixture: f,
                closeId: close.id,
            });
            const [currentSpec] = await db
                .insert(schema.opinionGroupSpecTable)
                .values({
                    ...splitRow(f.spec).values,
                    version: f.spec.version + 1,
                })
                .returning();
            await db
                .insert(schema.opinionGroupVariantTable)
                .values({ opinionGroupSpecId: currentSpec.id, groupCount: 2 });
            const conversationId = f.parent.id;
            await db
                .update(schema.analysisInputParticipantEligibilityTable)
                .set({ userId: null, isAccountHidden: true })
                .where(
                    eq(
                        schema.analysisInputParticipantEligibilityTable
                            .inputSnapshotId,
                        f.snapshot.inputSnapshotId,
                    ),
                );
            if (inputMode === "live") {
                await db
                    .update(schema.conversationAnalysisCloseTable)
                    .set({ selectedInputMode: "live" })
                    .where(
                        eq(schema.conversationAnalysisCloseTable.id, close.id),
                    );
            }
            const ordinary = await scheduleAnalysisUpdate({
                db,
                log,
                conversationId,
                moderationChanged: inputMode === "closing",
            });
            const generations = schema.polisAnalysisCloseGenerationTable;
            const revision =
                inputMode === "closing"
                    ? first(await db.select().from(generations)).dataGeneration
                    : ordinary.dataGeneration;
            await db.insert(schema.opinionTable).values([
                { conversationId, slugId: "erased01", deletedAt: new Date() },
                { conversationId, slugId: "erased02", deletedAt: new Date() },
            ]);
            await db
                .insert(schema.opinionGroupVariantTable)
                .values({ opinionGroupSpecId: secondSpec.id, groupCount: 2 });
            const script = [
                "import os",
                "from dataclasses import replace",
                "from sqlalchemy import create_engine",
                "from sqlalchemy.orm import Session",
                "from agora_analysis_worker_shared.analysis_compute import CandidateAssessment, ComputedGroupOpinionStats, ComputedOpinionGroup, ComputedOpinionGroupCandidate, ComputedRepresentativeOpinion, compute_analysis_bundle",
                "from agora_analysis_worker_shared.db import capture_closing_analysis_input, claim_work_items_and_fetch_inputs_batch, fetch_claimable_work_conversation_ids, fetch_opinion_group_configs, persist_analysis_baselines_batch, persist_computed_analysis_results_batch, persist_empty_vote_matrix_results_batch",
                "from agora_analysis_worker_shared.input_snapshot import prepare_input_snapshot",
                "from agora_analysis_worker_shared.retained_inputs import LiveAnalysisResultInput, prepare_analysis_baseline",
                "from agora_analysis_worker_shared.generated_models import AnalysisResultOutcomeEnum, PolisAnalysisCloseGeneration, VoteEnumSimple",
                "engine = create_engine(os.environ['AGORA_TEST_POSTGRES_DSN'])",
                `conversation_id = ${String(conversationId)}`,
                "def run_spec():",
                "    assert set(fetch_claimable_work_conversation_ids(engine, limit=5, analysis_engine_epoch=1)) == {conversation_id}",
                "    batch = claim_work_items_and_fetch_inputs_batch(engine, worker_id='test-worker', conversation_ids=[conversation_id], lease_ttl_seconds=60, limit=1, analysis_engine_epoch=1)",
                "    (claim,) = batch.claims",
                "    if claim.uses_closing_inputs:",
                "        assert not batch.inputs_by_conversation_id",
                "        with Session(engine) as session, session.begin():",
                "            result, capture = capture_closing_analysis_input(session=session, claim=claim)",
                "        with Session(engine) as session, session.begin():",
                "            assert capture_closing_analysis_input(session=session, claim=claim) == (result, capture)",
                "        config = fetch_opinion_group_configs(engine, opinion_group_spec_ids=[claim.opinion_group_spec_id])[claim.opinion_group_spec_id]",
                "        computed = compute_analysis_bundle(snapshot=result.numerical, config=config)",
                ...(retainsSurveyChoices
                    ? [
                          "        success = AnalysisResultOutcomeEnum.success",
                          "        groups = []",
                          "        for index in range(2):",
                          "            representative = ComputedRepresentativeOpinion(index, VoteEnumSimple.agree, 0.9, 1, {})",
                          "            stats = ComputedGroupOpinionStats(index, 1, 0, 0, representative)",
                          "            groups.append(ComputedOpinionGroup(str(index), index, [index], [representative], [stats]))",
                          "        candidate = ComputedOpinionGroupCandidate(opinion_group_variant_id=config.variants[0].id, group_count=2, outcome=success, outcome_reason=None, raw_output=None, groups=groups, assessment=CandidateAssessment(0.5, 0, 1, 0.5, None), opinion_metrics=[])",
                          "        computed = replace(computed, outcome=success, outcome_reason=None, candidates=[candidate])",
                      ]
                    : []),
                "        persist_computed_analysis_results_batch(engine, claims=[claim], stored_input_snapshots_by_conversation_id={conversation_id: capture}, inputs_by_conversation_id={conversation_id: result}, bundles_by_conversation_id={conversation_id: computed}, ai_generation_expected=False)",
                "    else:",
                "        inputs = batch.inputs_by_conversation_id[conversation_id]",
                "        assert not inputs.complete.votes and not inputs.complete.opinions",
                "        prepared = prepare_input_snapshot(conversation_id=conversation_id, data_generation=claim.data_generation, rows=inputs.complete.votes, opinion_rows=inputs.complete.opinions)",
                "        baseline = prepare_analysis_baseline(effective=prepared, complete=prepared, source_counts=inputs.source_counts)",
                "        stored = persist_analysis_baselines_batch(engine, baselines=[baseline])",
                "        persist_empty_vote_matrix_results_batch(engine, claims=[claim], stored_input_snapshots_by_conversation_id=stored, inputs_by_conversation_id={conversation_id: LiveAnalysisResultInput(numerical=prepared, counters=inputs.counters)})",
                "    return claim",
                "try:",
                "    closing_count = 0",
                "    while fetch_claimable_work_conversation_ids(engine, limit=5, analysis_engine_epoch=1):",
                "        claim = run_spec()",
                "        if claim.uses_closing_inputs:",
                "            closing_count += 1",
                "            if closing_count == 1:",
                "                with Session(engine) as session:",
                `                    assert session.get_one(PolisAnalysisCloseGeneration, (conversation_id, ${String(revision)})).published_at is None`,
                `    assert closing_count == ${inputMode === "closing" ? "2" : "0"}`,
                "    assert not fetch_claimable_work_conversation_ids(engine, limit=5, analysis_engine_epoch=1)",
                "finally:",
                "    engine.dispose()",
            ].join("\n");
            await runPython({ script });
            const derived = first(
                await db
                    .select()
                    .from(schema.analysisInputSnapshotTable)
                    .where(
                        eq(
                            schema.analysisInputSnapshotTable.dataGeneration,
                            revision,
                        ),
                    ),
            );
            expect(
                first(
                    await db
                        .select()
                        .from(schema.analysisInputBaselineTable)
                        .where(
                            eq(
                                schema.analysisInputBaselineTable
                                    .inputSnapshotId,
                                derived.id,
                            ),
                        ),
                ),
            ).toMatchObject({
                baselineInputSnapshotId:
                    inputMode === "closing"
                        ? f.snapshot.inputSnapshotId
                        : derived.id,
                participantIndices: inputMode === "closing" ? [0, 1] : [],
                opinionIndices: inputMode === "closing" ? [0, 1] : [],
            });
            expect(
                await db
                    .select()
                    .from(schema.analysisInputParticipantEligibilityTable)
                    .where(
                        eq(
                            schema.analysisInputParticipantEligibilityTable
                                .inputSnapshotId,
                            derived.id,
                        ),
                    ),
            ).toEqual([]);
            const view = schema.conversationViewSnapshotTable;
            const replacements = await db
                .select()
                .from(view)
                .where(eq(view.closeReplacementGeneration, revision))
                .orderBy(desc(view.createdAt), desc(view.id));
            const events = await db
                .select()
                .from(schema.realtimeEventOutboxTable);
            const served = first(
                await db.select().from(schema.conversationAnalysisCloseTable),
            );
            if (inputMode === "closing") {
                const published = await db.select().from(generations);
                expect(published).toMatchObject([
                    { inputSnapshotId: derived.id },
                ]);
                expect(first(published).publishedAt).toBeInstanceOf(Date);
                expect(replacements).toHaveLength(2);
                expect(served).toMatchObject({
                    servedInputMode: "closing",
                    servedResultRevision: revision,
                    requestedResultRevision: revision,
                    selectionRevision: 2,
                });
                const closingEvents = events
                    .map((event) =>
                        zodSSEConversationAnalysisUpdatedData.parse(
                            event.payload,
                        ),
                    )
                    .filter(
                        (event) =>
                            event.conversationViewSnapshotId ===
                            first(replacements).id,
                    );
                expect(closingEvents).toHaveLength(1);
                expect(first(closingEvents)).toMatchObject({
                    conversationViewSnapshotId: first(replacements).id,
                    checkpointChanged: false,
                });
                const servedView = first(replacements);
                const originalView = first(
                    await db
                        .select()
                        .from(schema.polisAnalysisCloseTable)
                        .where(
                            eq(
                                schema.polisAnalysisCloseTable
                                    .opinionGroupSpecId,
                                servedView.opinionGroupSpecId,
                            ),
                        ),
                );
                const surveyRead = {
                    db,
                    conversationSlugId: f.parent.slugId,
                    analysisView: undefined,
                    accessLevel: "public",
                    displayLanguage: "en",
                } satisfies Omit<
                    Parameters<typeof fetchSurveyAggregatedResults>[0],
                    "checkpointViewSnapshotId"
                >;
                const frozen = await fetchSurveyAggregatedResults({
                    ...surveyRead,
                    checkpointViewSnapshotId: undefined,
                });
                if (retainsSurveyChoices) {
                    expect(frozen.source).toMatchObject({
                        kind: "polis_frame",
                        viewSnapshotId: servedView.id,
                    });
                    expect(frozen.source).toHaveProperty(
                        "candidateId",
                        expect.any(Number),
                    );
                    expect(frozen.suppressedRows).toMatchObject([
                        { scope: "overall", count: 1 },
                        { scope: "cluster", clusterId: "0", count: 0 },
                        { scope: "cluster", clusterId: "1", count: 1 },
                    ]);
                } else {
                    expect(frozen.source).toEqual({
                        kind: "original_close",
                        viewSnapshotId: servedView.id,
                        originalViewSnapshotId:
                            originalView.originalViewSnapshotId,
                    });
                    expect(frozen.suppressedRows).toMatchObject([
                        { scope: "overall", count: 1 },
                    ]);
                }
                expect(frozen.fullRows).toBeUndefined();

                const closingCheckpoint = await fetchSurveyAggregatedResults({
                    ...surveyRead,
                    checkpointViewSnapshotId: f.view.id,
                });
                const anchoredView = first(
                    replacements.filter(
                        (row) => row.opinionGroupSpecId === f.spec.id,
                    ),
                );
                expect(closingCheckpoint.source).toMatchObject({
                    kind: retainsSurveyChoices
                        ? "polis_frame"
                        : "original_close",
                    viewSnapshotId: anchoredView.id,
                });
                expect(closingCheckpoint.suppressedRows).toEqual(
                    frozen.suppressedRows,
                );
                expect(first(closingEvents).closingCheckpointIds).toContain(
                    f.view.id,
                );
                if (survey === undefined)
                    throw new Error("Missing retained survey fixture");
                const originalSurvey = await db
                    .select()
                    .from(schema.surveyAggregateResultTable)
                    .where(
                        eq(
                            schema.surveyAggregateResultTable.candidateId,
                            survey.candidateId,
                        ),
                    );
                expect(originalSurvey).toMatchObject([
                    { scope: "opinion_group", fullCount: 1 },
                ]);
            } else {
                expect(await db.select().from(generations)).toEqual([]);
                expect(replacements).toEqual([]);
                expect(served).toMatchObject({
                    servedInputMode: "live",
                    servedResultRevision: revision,
                    requestedResultRevision: revision,
                });
                const ordinaryViews = await db
                    .select({ activatedAt: view.activatedAt })
                    .from(view)
                    .innerJoin(
                        schema.analysisSnapshotTable,
                        eq(
                            view.analysisSnapshotId,
                            schema.analysisSnapshotTable.id,
                        ),
                    )
                    .where(
                        eq(
                            schema.analysisSnapshotTable.dataGeneration,
                            revision,
                        ),
                    );
                expect(ordinaryViews).toHaveLength(2);
                for (const row of ordinaryViews)
                    expect(row.activatedAt).toBeInstanceOf(Date);
            }
            for (const replacement of replacements) {
                expect(replacement.activatedAt).toBeNull();
                expect(replacement.surveyAggregateSnapshotId).toEqual(
                    retainsSurveyChoices ? expect.any(Number) : null,
                );
                expect(replacement.voteCount).toBe(
                    inputMode === "closing" ? 2 : 0,
                );
            }
            expect(
                await db
                    .select()
                    .from(schema.conversationViewSnapshotCheckpointReasonTable),
            ).toHaveLength(2);
            const opinions = await db
                .select()
                .from(schema.analysisSnapshotOpinionTable);
            expect(opinions).toHaveLength(inputMode === "closing" ? 4 : 0);
            expect(
                opinions.every((opinion) => opinion.opinionContentId === null),
            ).toBe(true);
        },
        40_000,
    );

    it("seals shared selection and native references without changing the closing graph", async () => {
        const f = await closingFixture();
        const { close, refs } = await bindInitialClose({ fixture: f });
        expect(close.selectedInputMode).toBe("closing");
        expect(refs.originalViewSnapshotId).toBe(f.view.id);
        expect(
            first(await db.select().from(schema.conversationViewSnapshotTable)),
        ).toEqual(f.view);
        await db
            .update(schema.conversationAnalysisCloseTable)
            .set({ selectedInputMode: "live" })
            .where(eq(schema.conversationAnalysisCloseTable.id, close.id));
        expect(
            first(await db.select().from(schema.conversationAnalysisCloseTable))
                .selectedInputMode,
        ).toBe("live");
        await expect(
            db
                .insert(schema.conversationAnalysisCloseTable)
                .values(f.closeValues),
        ).rejects.toMatchObject({ cause: { code: "23505" } });
    });

    // API-only jobs do not install the Python worker toolchain.
    it.runIf(process.env.AGORA_TEST_PYTHON_WORKER === "true")(
        "runs the worker finalizer against the canonical PostgreSQL close contracts",
        async () => {
            const f = await closingFixture();
            await db
                .update(schema.conversationTable)
                .set({ closedFinalizedAt: null })
                .where(eq(schema.conversationTable.id, f.parent.id));
            const script = [
                "import os",
                "from sqlalchemy import create_engine",
                "from sqlalchemy.orm import Session",
                "from agora_analysis_worker_shared.analysis_lifecycle import finalize_closed_analysis",
                "engine = create_engine(os.environ['AGORA_TEST_POSTGRES_DSN'])",
                "try:",
                "    with Session(engine) as session, session.begin():",
                "        finalize_closed_analysis(session, conversation_ids=[int(os.environ['AGORA_TEST_CONVERSATION_ID'])])",
                "finally:",
                "    engine.dispose()",
            ].join("\n");
            await runPython({
                script,
                env: { AGORA_TEST_CONVERSATION_ID: String(f.parent.id) },
            });
            const close = first(
                await db.select().from(schema.conversationAnalysisCloseTable),
            );
            expect(close.selectedInputMode).toBe("closing");
            expect(close.closeEpoch).toBe(f.parent.voteBufferEpoch);
            expect(close.sourceRevision).toBe(2);
            expect(
                first(await db.select().from(schema.polisAnalysisCloseTable)),
            ).toMatchObject({
                closeId: close.id,
                originalViewSnapshotId: f.view.id,
            });
            expect(
                await db.select().from(schema.conversationViewSnapshotTable),
            ).toHaveLength(1);
        },
        40_000,
    );

    it.each([
        {
            name: "open",
            change: {
                isClosed: false,
                closedFinalizedAt: null,
                closingTargetRevision: null,
            },
        },
        { name: "erased", change: { currentContentId: null } },
        {
            name: "deleted",
            change: { deletedAt: new Date(), currentContentId: null },
        },
        { name: "importing", change: { isImporting: true } },
        { name: "undrained", change: { voteBufferDrained: false } },
        { name: "epoch", change: { voteBufferEpoch: randomUUID() } },
        { name: "revision", change: { closingTargetRevision: 3 } },
        { name: "finalization", change: { closedFinalizedAt: new Date(0) } },
    ])(
        "fences selection after parent invalidation: $name",
        async ({ change }) => {
            const f = await closingFixture();
            const { close } = await bindInitialClose({ fixture: f });
            await db.update(schema.conversationTable).set(change);
            await expect(
                db
                    .update(schema.conversationAnalysisCloseTable)
                    .set({ selectedInputMode: "live" })
                    .where(
                        eq(schema.conversationAnalysisCloseTable.id, close.id),
                    ),
            ).rejects.toMatchObject({
                cause: { constraint_name: "analysis_close_current" },
            });
        },
    );

    it("rejects rebinding or deleting close provenance and defaulting a new close to Live", async () => {
        const f = await closingFixture();
        await expect(
            db
                .insert(schema.conversationAnalysisCloseTable)
                .values({ ...f.closeValues, selectedInputMode: "live" }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_close_initial_mode" },
        });
        const { close } = await bindInitialClose({ fixture: f });
        await expect(
            db
                .update(schema.conversationAnalysisCloseTable)
                .set({ sourceRevision: 3 })
                .where(eq(schema.conversationAnalysisCloseTable.id, close.id)),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_close_immutable" },
        });
        await expect(
            db
                .delete(schema.conversationAnalysisCloseTable)
                .where(eq(schema.conversationAnalysisCloseTable.id, close.id)),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_close_immutable" },
        });
        await expect(
            db
                .update(schema.polisAnalysisCloseTable)
                .set({ originalViewSnapshotId: f.view.id }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_analysis_close_immutable" },
        });
    });

    it.each([
        "inactive",
        "open",
        "missing_result",
        "missing_analysis",
        "checkpoint",
    ])(
        "rejects a non-native or incomplete original checkpoint: %s",
        async (invalidation) => {
            const f = await closingFixture();
            switch (invalidation) {
                case "inactive":
                    await db
                        .update(schema.conversationViewSnapshotTable)
                        .set({ activatedAt: null });
                    break;
                case "open":
                    await db
                        .update(schema.conversationViewSnapshotTable)
                        .set({ isClosed: false });
                    break;
                case "missing_result":
                    await db.delete(schema.analysisSnapshotResultTable);
                    break;
                case "missing_analysis":
                    await db
                        .update(schema.conversationViewSnapshotTable)
                        .set({ analysisSnapshotId: null });
                    break;
                case "checkpoint":
                    await db.delete(
                        schema.conversationViewSnapshotCheckpointReasonTable,
                    );
                    break;
            }
            await expect(
                db.transaction(
                    async (tx) =>
                        await bindInitialClose({ fixture: f, database: tx }),
                ),
            ).rejects.toMatchObject({
                cause: { constraint_name: "polis_analysis_close_checkpoint" },
            });
            expect(
                await db.select().from(schema.polisAnalysisCloseTable),
            ).toEqual([]);
            expect(
                await db.select().from(schema.conversationAnalysisCloseTable),
            ).toEqual([]);
        },
    );

    it("protects closing numerical and survey provenance while permitting content erasure", async () => {
        const f = await closingFixture();
        await bindInitialClose({ fixture: f });
        await expect(
            db
                .update(schema.conversationViewSnapshotTable)
                .set({ totalVoteCount: 0 }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_closing_view_immutable" },
        });
        await expect(
            db.delete(schema.conversationViewSnapshotTable),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_closing_view_immutable" },
        });
        await expect(
            db.delete(schema.conversationViewSnapshotCheckpointReasonTable),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_closing_checkpoint_immutable" },
        });
        await db
            .update(schema.conversationViewSnapshotTable)
            .set({ conversationContentId: null });
        const redacted = first(
            await db.select().from(schema.conversationViewSnapshotTable),
        );
        expect(redacted).toEqual({ ...f.view, conversationContentId: null });
        await expect(
            db
                .update(schema.conversationViewSnapshotTable)
                .set({ conversationContentId: f.view.conversationContentId }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "polis_closing_view_immutable" },
        });
    });

    async function certify({
        inputId,
        baselineId,
        conversationId,
        indices,
        sourceVoteCount = 2,
        sourceParticipantCount = 2,
    }: {
        inputId: number;
        baselineId: number;
        conversationId: number;
        indices: number[];
        sourceVoteCount?: number;
        sourceParticipantCount?: number;
    }) {
        await db.insert(schema.analysisInputBaselineTable).values({
            inputSnapshotId: inputId,
            baselineInputSnapshotId: baselineId,
            conversationId,
            participantIndices: indices,
            opinionIndices: indices,
            sourceVoteCount,
            sourceParticipantCount,
        });
    }

    it("allows one-way export revocation without changing certified evidence", async () => {
        const { complete } = await seedComplete();
        const input = schema.analysisInputSnapshotTable;
        const certified = eq(input.id, complete.id);
        const revokedAt = new Date();
        await expect(
            db
                .update(input)
                .set({ exportVotesRevokedAt: revokedAt, voteCount: 0 })
                .where(certified),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_input_immutable" },
        });
        const [revoked] = await db
            .update(input)
            .set({ exportVotesRevokedAt: revokedAt })
            .where(certified)
            .returning();
        expect(revoked).toMatchObject({
            exportVotesRevokedAt: revokedAt,
            voteCount: complete.voteCount,
            payload: complete.payload,
        });
        await expect(
            db
                .update(input)
                .set({ exportVotesRevokedAt: null })
                .where(certified),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_input_immutable" },
        });
    });

    it.each([
        { indices: [0] },
        { indices: [2] },
        { indices: [1, 1] },
        { indices: [] },
    ])(
        "rejects invalid participant projections $indices",
        async ({ indices }) => {
            const f = await seedProjection();
            await expect(
                certify({ ...f.projection, indices }),
            ).rejects.toThrow();
            expect(
                await db.select().from(schema.analysisInputBaselineTable),
            ).toHaveLength(1);
        },
    );

    it("rejects legacy evidence, source chains, and mutating accepted references", async () => {
        const f = await seedProjection();
        const legacy = await capture({
            conversationId: f.conversation.id,
            participantCount: 0,
            opinionCount: 0,
            payloadVersion: 1,
        });
        await expect(
            certify({
                inputId: legacy.id,
                baselineId: legacy.id,
                conversationId: f.conversation.id,
                indices: [],
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_baseline_scope" },
        });
        await certify(f.projection);
        const next = await capture({
            conversationId: f.conversation.id,
            participantCount: 0,
            opinionCount: 0,
        });
        await expect(
            certify({
                inputId: next.id,
                baselineId: f.effective.id,
                conversationId: f.conversation.id,
                indices: [],
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_baseline_direct" },
        });
        await expect(
            db
                .update(schema.analysisInputBaselineTable)
                .set({ baselineInputSnapshotId: f.effective.id })
                .where(
                    eq(
                        schema.analysisInputBaselineTable.inputSnapshotId,
                        f.effective.id,
                    ),
                ),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_input_immutable" },
        });
    });

    it.each([
        { sourceVoteCount: 1, sourceParticipantCount: 1 },
        { sourceVoteCount: 3, sourceParticipantCount: 2 },
        { sourceVoteCount: 2, sourceParticipantCount: 3 },
    ])(
        "rejects source totals outside the certified baseline: %j",
        async (counts) => {
            const f = await seedProjection();
            await expect(
                certify({ ...f.projection, ...counts }),
            ).rejects.toMatchObject({
                cause: { constraint_name: "analysis_baseline_source_counts" },
            });
        },
    );

    it("retains immutable broader source totals without enlarging the eligible matrix", async () => {
        const counts = { sourceVoteCount: 5, sourceParticipantCount: 3 };
        const f = await seedProjection(counts);
        await certify(f.projection);
        const certificates = await db
            .select()
            .from(schema.analysisInputBaselineTable);
        expect(certificates).toHaveLength(2);
        for (const certificate of certificates)
            expect(certificate).toMatchObject(counts);
        expect(f.complete.participantCount).toBe(2);
        expect(f.effective.participantCount).toBe(1);
        await expect(
            db
                .update(schema.analysisInputBaselineTable)
                .set({ sourceVoteCount: 6 }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_input_immutable" },
        });
    });

    it("serializes publication with retirement and retains both certified graphs after private unlinking", async () => {
        const f = await seedProjection();
        const publication = {
            conversationId: f.conversation.id,
            inputSnapshotId: f.effective.id,
            dataGeneration: 2,
            computedAt: new Date(),
        };
        await expect(
            db.insert(schema.analysisSnapshotTable).values(publication),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_publication_evidence" },
        });
        await certify(f.projection);
        await db.transaction(async (tx) => {
            await tx.insert(schema.analysisSnapshotTable).values(publication);
            await expect(
                db.transaction(async (retirement) => {
                    await retirement.execute(
                        sql`SET LOCAL lock_timeout = '100ms'`,
                    );
                    await retirement
                        .delete(schema.analysisInputBaselineTable)
                        .where(
                            eq(
                                schema.analysisInputBaselineTable
                                    .inputSnapshotId,
                                f.effective.id,
                            ),
                        );
                }),
            ).rejects.toMatchObject({ cause: { code: "55P03" } });
        });
        await expect(
            db.insert(schema.analysisSnapshotTable).values({
                ...publication,
                dataGeneration: 3,
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_publication_evidence" },
        });
        await db.update(schema.analysisInputParticipantEligibilityTable).set({
            userId: null,
            isAccountHidden: true,
        });
        for (const id of [f.complete.id, f.effective.id]) {
            await expect(
                db
                    .update(schema.analysisInputSnapshotTable)
                    .set({
                        payload: Buffer.from("changed").toString("base64url"),
                    })
                    .where(eq(schema.analysisInputSnapshotTable.id, id)),
            ).rejects.toMatchObject({
                cause: { constraint_name: "analysis_input_immutable" },
            });
            await expect(
                db
                    .delete(schema.analysisInputBaselineTable)
                    .where(
                        eq(
                            schema.analysisInputBaselineTable.inputSnapshotId,
                            id,
                        ),
                    ),
            ).rejects.toMatchObject({
                cause: { constraint_name: "analysis_input_retained" },
            });
            await expect(
                db
                    .delete(schema.analysisInputSnapshotTable)
                    .where(eq(schema.analysisInputSnapshotTable.id, id)),
            ).rejects.toMatchObject({
                cause: { constraint_name: "analysis_input_immutable" },
            });
        }
        expect(
            await db.select().from(schema.analysisInputBaselineTable),
        ).toHaveLength(2);
    });

    it("cannot publish after unused evidence is retired", async () => {
        const f = await seedProjection();
        await certify(f.projection);
        await db
            .delete(schema.analysisInputBaselineTable)
            .where(
                eq(
                    schema.analysisInputBaselineTable.inputSnapshotId,
                    f.effective.id,
                ),
            );
        await expect(
            db.insert(schema.analysisSnapshotTable).values({
                conversationId: f.conversation.id,
                inputSnapshotId: f.effective.id,
                dataGeneration: 2,
                computedAt: new Date(),
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "analysis_publication_evidence" },
        });
    });
});
