import { randomUUID } from "node:crypto";
import { seedProjectSurvey } from "./fixtures/projectSurvey.js";
import { readFileSync } from "node:fs";
import { and, eq, isNull } from "drizzle-orm";
import { pushTestSchema } from "./pushTestSchema.js";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../src/shared-backend/schema.js";
import { findAccountParticipationSource } from "../src/shared-backend/accountParticipationSources.js";
import { deleteUserAccount } from "../src/service/account.js";
import { hashWithSalt } from "../src/crypto.js";
import { base64Decode, base64Encode } from "../src/shared-app-api/base64.js";
import { mergeGuestIntoVerifiedUser } from "../src/service/merge.js";
import {
    fenceAccountRestore,
    type readAccountInventory,
} from "../src/service/accountRestoreFence.js";
import { beginAccountPurge } from "../src/shared-backend/accountLifecycle.js";
import { reconcilePrivateResponses } from "../src/service/mergeResponses.js";
import { guestReview } from "../src/service/guestReview.js";
import { withdrawOwnedSurveyResponse } from "../src/service/surveyAnswerOptions.js";

function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing deletion fixture");
    return row;
}

describe("account deletion and guest participation", () => {
    let container: StartedTestContainer;
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    beforeAll(async () => {
        container = await new GenericContainer("postgres:16-alpine")
            .withEnvironment({
                POSTGRES_USER: "postgres",
                POSTGRES_PASSWORD: "postgres",
                POSTGRES_DB: "deletion_test",
            })
            .withExposedPorts(5432)
            .start();
        const connection = {
            host: container.getHost(),
            port: container.getMappedPort(5432),
            user: "postgres",
            password: "postgres",
            database: "deletion_test",
        };
        client = postgres({ ...connection, onnotice: () => undefined });
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
        } finally {
            await pool.end();
        }
        await client.unsafe(
            readFileSync(
                new URL(
                    "../scripts/prepare-ranking-account-source-contract.sql",
                    import.meta.url,
                ),
                "utf8",
            ),
        );
        await client.unsafe(
            readFileSync(
                new URL(
                    "../scripts/prepare-device-retirement-contract.sql",
                    import.meta.url,
                ),
                "utf8",
            ),
        );
    }, 120_000);
    beforeEach(async () => {
        await client.unsafe(
            'TRUNCATE "user", project RESTART IDENTITY CASCADE',
        );
    });
    afterAll(async () => {
        await client?.end({ timeout: 5 });
        await container?.stop();
    });

    async function seed(
        method: "guest_device" | "email" | "phone" | "passport" = "email",
    ) {
        const userId = randomUUID();
        const oldKey = `did:key:zOld${userId}`;
        const email = `${userId}@example.org`;
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: userId.slice(0, 20) });
        await db.insert(schema.deviceTable).values({
            didWrite: oldKey,
            userId,
            userAgent: "original",
            sessionExpiry: new Date(Date.now() + 86_400_000),
        });
        if (method === "email") {
            await db
                .insert(schema.emailTable)
                .values({ email, type: "primary", userId });
        } else if (method === "phone") {
            const phoneHash = base64Encode(
                await hashWithSalt({
                    value: "+33612345678",
                    salt: base64Decode("test"),
                }),
            );
            await db.insert(schema.phoneTable).values({
                userId,
                phoneHash,
                lastTwoDigits: 78,
                countryCallingCode: "33",
                pepperVersion: 0,
            });
        } else if (method === "passport") {
            await db.insert(schema.zkPassportTable).values({
                userId,
                nullifier: "1",
                citizenship: "FR",
                sex: "F",
            });
        }
        const project = first(
            await db
                .insert(schema.projectTable)
                .values({
                    slug: userId,
                    title: "Deletion",
                    directoryVisibility: "unlisted",
                })
                .returning(),
        );
        const config = first(
            await db
                .insert(schema.polisConversationConfigTable)
                .values({})
                .returning(),
        );
        const conversation = first(
            await db
                .insert(schema.conversationTable)
                .values({
                    slugId: "delete01",
                    projectId: project.id,
                    polisConfigId: config.id,
                })
                .returning(),
        );
        const content = first(
            await db
                .insert(schema.conversationContentTable)
                .values({ conversationId: conversation.id, title: "Deletion" })
                .returning(),
        );
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.conversationTable.id, conversation.id));
        const opinion = first(
            await db
                .insert(schema.opinionTable)
                .values({
                    slugId: "delete02",
                    authorId: userId,
                    conversationId: conversation.id,
                })
                .returning(),
        );
        const source = first(
            await db
                .insert(schema.opinionContentTable)
                .values({
                    opinionId: opinion.id,
                    conversationContentId: content.id,
                    content: "Retained private text",
                })
                .returning(),
        );
        await db
            .update(schema.opinionTable)
            .set({ currentContentId: source.id })
            .where(eq(schema.opinionTable.id, opinion.id));
        return {
            userId,
            oldKey,
            projectId: project.id,
            email,
            opinionId: opinion.id,
            conversationId: conversation.id,
            configId: config.id,
        };
    }
    it("checks restore coverage in pages and replays only present accounts", async () => {
        const { userId } = await seed();
        const acceptedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
        const inventory: Awaited<ReturnType<typeof readAccountInventory>> =
            new Map();
        for (let i = 0; i < 501; i++) {
            inventory.set(randomUUID(), {
                reason: "account_deletion",
                acceptedAt,
                journalEntryId: randomUUID(),
            });
        }
        let reads = 0;
        const instrumented = drizzle({
            client,
            logger: {
                logQuery: () => {
                    reads++;
                },
            },
        });
        await fenceAccountRestore({
            db: instrumented,
            inventory,
            mode: "verify",
        });
        expect(reads).toBeLessThanOrEqual(3);
        inventory.set(userId, {
            acceptedAt,
            journalEntryId: randomUUID(),
            reason: "account_deletion",
        });
        await expect(
            fenceAccountRestore({ db, inventory, mode: "verify" }),
        ).rejects.toThrow("still present");
        await expect(
            fenceAccountRestore({ db, inventory, mode: "check-source" }),
        ).rejects.toThrow("Conflicting");
        await fenceAccountRestore({ db, inventory, mode: "replay" });
        await fenceAccountRestore({ db, inventory, mode: "replay" });
        await fenceAccountRestore({ db, inventory, mode: "check-source" });
        await expect(
            fenceAccountRestore({ db, inventory, mode: "verify" }),
        ).rejects.toThrow("still present");
        inventory.delete(userId);
        await expect(
            fenceAccountRestore({ db, inventory, mode: "verify" }),
        ).rejects.toThrow("Unjournaled");
    });

    it("requires a committed guest merge before restore and purge", async () => {
        const { userId } = await seed("guest_device");
        const acceptedAt = new Date();
        const journalEntryId = randomUUID();
        const inventory: Awaited<ReturnType<typeof readAccountInventory>> =
            new Map([
                [userId, { acceptedAt, journalEntryId, reason: "guest_merge" }],
            ]);
        const replay = () =>
            fenceAccountRestore({ db, inventory, mode: "replay" });
        await expect(replay()).rejects.toThrow("committed guest merge");
        const account = schema.userTable;
        expect(first(await db.select().from(account)).isDeleted).toBe(false);
        await db
            .update(account)
            .set({
                isDeleted: true,
                deletedAt: acceptedAt,
                deletionReason: "guest_merge",
            })
            .where(eq(account.id, userId));
        const begin = () =>
            db.transaction((tx) => beginAccountPurge({ db: tx, userId }));
        await expect(begin()).resolves.toBe(false);
        await expect(replay()).rejects.toThrow("committed guest merge");
        await db
            .update(account)
            .set({ deletionRequestedAt: acceptedAt })
            .where(eq(account.id, userId));
        await db
            .insert(schema.accountPurgeTaskTable)
            .values({ userId, journalEntryId });
        await fenceAccountRestore({ db, inventory, mode: "check-source" });
        await replay();
        await expect(begin()).resolves.toBe(true);
        await expect(
            fenceAccountRestore({
                db,
                inventory: new Map([
                    [
                        userId,
                        {
                            acceptedAt,
                            journalEntryId,
                            reason: "account_deletion",
                        },
                    ],
                ]),
                mode: "replay",
            }),
        ).rejects.toThrow("Unjournaled");
    });

    it("moves only live comparison scores to empty verified sessions", async () => {
        const { userId: guestUserId, projectId } = await seed("guest_device");
        const verifiedUserId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: verifiedUserId, username: "verified" });
        const scores = schema.comparisonUserEntityScoreTable;
        const destinations: number[] = [];
        const withHistory: number[] = [];
        for (const [i, state] of [
            "empty",
            "empty",
            "active",
            "withdrawn",
        ].entries()) {
            const occupied = state === "active";
            const config = first(
                await db
                    .insert(schema.rankingConversationConfigTable)
                    .values({ rankingMode: "pairwise" })
                    .returning(),
            );
            const conversation = first(
                await db
                    .insert(schema.conversationTable)
                    .values({
                        slugId: `merget0${i}`,
                        projectId,
                        rankingConfigId: config.id,
                        conversationType: "prioritizing",
                        prioritizationType: "comparisons",
                    })
                    .returning(),
            );
            const history = [
                {
                    best: "winner01",
                    worst: "loser001",
                    set: ["winner01", "loser001"],
                },
            ];
            const from = first(
                await db
                    .insert(schema.comparisonResponseTable)
                    .values({
                        participantId: guestUserId,
                        conversationId: conversation.id,
                        comparisons: history,
                    })
                    .returning(),
            );
            const to = first(
                await db
                    .insert(schema.comparisonResponseTable)
                    .values({
                        participantId: verifiedUserId,
                        conversationId: conversation.id,
                        comparisons: state === "active" ? history : [],
                    })
                    .returning(),
            );
            await db.insert(schema.comparisonAnswerTable).values({
                comparisonResponseId: from.id,
                position: 0,
                bestSlugId: "winner01",
                worstSlugId: "loser001",
                candidateSet: ["winner01", "loser001"],
            });
            if (state === "withdrawn") {
                await db.insert(schema.comparisonAnswerTable).values({
                    comparisonResponseId: to.id,
                    position: 0,
                    bestSlugId: "winner01",
                    worstSlugId: "loser001",
                    candidateSet: ["winner01", "loser001"],
                    cancelledByOperationId: randomUUID(),
                    deletedAt: new Date(),
                });
            }
            destinations.push(occupied ? from.id : to.id);
            if (occupied) withHistory.push(from.id);
            withHistory.push(to.id);
            const row = {
                comparisonResponseId: from.id,
                entitySlugId: "winner01",
                score: i,
                uncertaintyLeft: 0.1,
                uncertaintyRight: 0.3,
            };
            await db.insert(scores).values([
                row,
                { ...row, entitySlugId: "loser001", deletedAt: new Date() },
                {
                    ...row,
                    comparisonResponseId: to.id,
                    score: 99,
                    deletedAt: new Date(),
                },
            ]);
        }
        const review = await db.transaction((tx) =>
            guestReview({
                db: tx,
                guestUserId,
                userId: verifiedUserId,
                attemptId: randomUUID(),
            }),
        );
        expect(review.counts).toContainEqual({
            category: "comparisons",
            transfer: 3,
            conflict: 1,
        });
        const queries: string[] = [];
        const instrumented = drizzle({
            client,
            logger: { logQuery: (q) => queries.push(q) },
        });
        await instrumented.transaction((tx) =>
            reconcilePrivateResponses({
                db: tx,
                guestUserId,
                verifiedUserId,
                now: new Date(),
            }),
        );
        const rows = await db.select().from(scores).orderBy(scores.score);
        expect(
            rows.filter((r) => !r.deletedAt).map((r) => r.comparisonResponseId),
        ).toEqual(destinations);
        const answers = await db.select().from(schema.comparisonAnswerTable);
        expect(
            answers
                .filter((a) => !a.deletedAt)
                .map((a) => a.comparisonResponseId)
                .sort(),
        ).toEqual(destinations.toSorted());
        const responses = await db
            .select()
            .from(schema.comparisonResponseTable);
        expect(
            responses
                .filter(
                    (r) => Array.isArray(r.comparisons) && r.comparisons.length,
                )
                .map((r) => r.id)
                .sort(),
        ).toEqual(withHistory.sort());
        const writes = queries.filter(
            (q) => q.startsWith("update") || q.startsWith("insert"),
        );
        expect(writes.length).toBeLessThanOrEqual(5);
    });

    it("moves whole guest project responses into empty slots without reviving withdrawn answers", async () => {
        const guest = await seed("guest_device");
        const userId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: "destination" });
        const other = first(
            await db
                .insert(schema.projectTable)
                .values({
                    slug: "other-project",
                    title: "Other",
                    directoryVisibility: "unlisted",
                })
                .returning(),
        );
        const moved = { projectId: guest.projectId, questionId: randomUUID() };
        const choice = randomUUID();
        const withheld = { projectId: other.id, questionId: randomUUID() };
        const withdrawn = { projectId: other.id, questionId: randomUUID() };
        const now = new Date("2026-10-01T10:00:00Z");
        const respond = await seedProjectSurvey({
            db,
            projectId: guest.projectId,
            questions: [
                {
                    id: moved.questionId,
                    options: [
                        { id: choice, label: "Other", allowsText: true },
                        { id: randomUUID(), label: "Walk" },
                    ],
                },
            ],
        });
        await respond({
            userId: guest.userId,
            questionId: moved.questionId,
            choice,
            writeIn: "By train",
        });
        const otherResponse = await seedProjectSurvey({
            db,
            projectId: other.id,
            questions: [
                { id: withheld.questionId },
                { id: withdrawn.questionId },
            ],
        });
        await otherResponse({
            userId: guest.userId,
            questionId: withheld.questionId,
        });
        const previous = await otherResponse({
            userId,
            questionId: withdrawn.questionId,
            withdrawnAt: now,
        });
        await db
            .update(schema.surveyAnswerTable)
            .set({ deletedAt: now })
            .where(eq(schema.surveyAnswerTable.id, previous.answerId));
        await db.insert(schema.surveyResponseTable).values({
            participantId: userId,
            projectId: guest.projectId,
        });
        const review = await db.transaction((tx) =>
            guestReview({
                db: tx,
                guestUserId: guest.userId,
                userId,
                attemptId: randomUUID(),
            }),
        );
        expect(review.counts).toContainEqual({
            category: "surveys",
            transfer: 2,
            conflict: 0,
        });
        expect(
            await db.transaction((tx) =>
                findAccountParticipationSource({ db: tx, userId }),
            ),
        ).toBe("survey_response");
        await db.transaction((tx) =>
            mergeGuestIntoVerifiedUser({
                db: tx,
                guestUserId: guest.userId,
                verifiedUserId: userId,
                now,
            }),
        );
        const {
            surveyResponseTable: response,
            surveyQuestionTable: question,
            surveyAnswerTable: answer,
            surveyAnswerOptionTable: selection,
        } = schema;
        const answers = await db
            .select({
                questionId: question.projectQuestionId,
                deletedAt: answer.deletedAt,
                withdrawnAt: response.withdrawnAt,
            })
            .from(response)
            .innerJoin(answer, eq(answer.surveyResponseId, response.id))
            .innerJoin(question, eq(question.id, answer.surveyQuestionId))
            .where(eq(response.participantId, userId));
        expect(answers).toHaveLength(3);
        const movedAnswers = await db
            .select({
                userId: response.participantId,
                writeIn: selection.writeIn,
                optionId: schema.surveyQuestionOptionTable.projectOptionId,
            })
            .from(response)
            .innerJoin(answer, eq(answer.surveyResponseId, response.id))
            .innerJoin(selection, eq(selection.surveyAnswerId, answer.id))
            .innerJoin(
                schema.surveyQuestionOptionTable,
                eq(
                    schema.surveyQuestionOptionTable.id,
                    selection.surveyQuestionOptionId,
                ),
            )
            .where(eq(response.projectId, guest.projectId));
        expect(movedAnswers).toEqual([
            { userId, writeIn: "By train", optionId: choice },
        ]);
        expect(answers).toEqual(
            expect.arrayContaining([
                { questionId: moved.questionId, deletedAt: null, withdrawnAt: null },
                { questionId: withheld.questionId, deletedAt: null, withdrawnAt: null },
                { questionId: withdrawn.questionId, deletedAt: now, withdrawnAt: null },
            ]),
        );
    });

    it.each(["absent", "empty", "withdrawn", "answered", "restarted"])(
        "reviews restarted guest answers without resuming participation (account: %s)",
        async (state) => {
            const guest = await seed("guest_device");
            const userId = randomUUID();
            await db
                .insert(schema.userTable)
                .values({ id: userId, username: "destination" });
            const owner = { projectId: guest.projectId };
            const questionId = randomUUID();
            const choice = randomUUID();
            const respond = await seedProjectSurvey({
                db,
                ...owner,
                questions: [
                    {
                        id: questionId,
                        options: [
                            { id: choice, label: "Other", allowsText: true },
                            { id: randomUUID(), label: "Walk" },
                        ],
                    },
                ],
            });
            const withdrawnAt = new Date("2026-10-01T10:00:00Z");
            const response = schema.surveyResponseTable;
            const answer = schema.surveyAnswerTable;
            const selection = schema.surveyAnswerOptionTable;
            const conflict = state === "answered" || state === "restarted";
            if (conflict) {
                await respond({
                    userId,
                    questionId,
                    choice,
                    writeIn: "Account",
                    withdrawnAt: state === "restarted" ? withdrawnAt : undefined,
                });
            } else if (state !== "absent") {
                await db.insert(response).values({
                    ...owner,
                    participantId: userId,
                    withdrawnAt: state === "withdrawn" ? withdrawnAt : null,
                });
            }
            const input = { userId: guest.userId, questionId, choice };
            await respond({ ...input, writeIn: "Before" });
            await db.transaction((tx) =>
                withdrawOwnedSurveyResponse({
                    db: tx,
                    owner,
                    userId: guest.userId,
                    now: withdrawnAt,
                }),
            );
            const attemptId = randomUUID();
            const review = () =>
                db.transaction((tx) =>
                    guestReview({
                        db: tx,
                        userId,
                        guestUserId: guest.userId,
                        attemptId,
                    }),
                );
            expect(
                (await review()).counts.some(
                    (row) => row.category === "surveys",
                ),
            ).toBe(false);
            const previous = await respond({ ...input, writeIn: "Restart" });
            const pending = await review();
            expect(pending.counts).toContainEqual({
                category: "surveys",
                transfer: conflict ? 0 : 1,
                conflict: conflict ? 1 : 0,
            });
            await respond({ ...input, previous, writeIn: "Edited" });
            const edited = await review();
            expect(edited.counts).toEqual(pending.counts);
            expect(edited.review).not.toBe(pending.review);
            await db.transaction((tx) =>
                mergeGuestIntoVerifiedUser({
                    db: tx,
                    guestUserId: guest.userId,
                    verifiedUserId: userId,
                    now: new Date(),
                }),
            );
            const account = first(
                await db
                    .select()
                    .from(response)
                    .where(eq(response.participantId, userId)),
            );
            expect(account.withdrawnAt).toEqual(
                state === "answered" ? null : withdrawnAt,
            );
            expect(account.completedAt).toBeNull();
            const answers = await db
                .select({ text: selection.writeIn })
                .from(answer)
                .innerJoin(selection, eq(selection.surveyAnswerId, answer.id))
                .where(
                    and(
                        eq(answer.surveyResponseId, account.id),
                        isNull(answer.deletedAt),
                        isNull(selection.deletedAt),
                    ),
                );
            expect(answers).toEqual([{ text: conflict ? "Account" : "Edited" }]);
        },
    );

    async function seedPrioritizationParticipation({
        method,
        isClosed,
    }: {
        method: "bws" | "pairwise" | "qv";
        isClosed: boolean;
    }) {
        const actor = await seed();
        const project = first(await db.select().from(schema.projectTable));
        const config =
            method === "qv"
                ? first(
                      await db
                          .insert(schema.qvConfigTable)
                          .values({
                              statementsLockedAt: new Date(),
                          })
                          .returning(),
                  )
                : first(
                      await db
                          .insert(schema.rankingConversationConfigTable)
                          .values({
                              rankingMode: method,
                          })
                          .returning(),
                  );
        const conversation = first(
            await db
                .insert(schema.conversationTable)
                .values({
                    slugId: randomUUID().slice(0, 8),
                    projectId: project.id,
                    conversationType: "prioritizing",
                    prioritizationType: method === "qv" ? "qv" : "comparisons",
                    creditVotingConfigId:
                        method === "qv" ? config.id : undefined,
                    rankingConfigId: method === "qv" ? undefined : config.id,
                    isClosed,
                    closingTargetRevision:
                        isClosed && method !== "qv" ? 0 : undefined,
                    closedFinalizedAt:
                        isClosed && method !== "qv" ? new Date() : undefined,
                })
                .returning(),
        );
        const content = first(
            await db
                .insert(schema.conversationContentTable)
                .values({
                    conversationId: conversation.id,
                    title: "Retained numerical participation",
                })
                .returning(),
        );
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.conversationTable.id, conversation.id));
        const participant = first(
            await db
                .insert(schema.conversationParticipantTable)
                .values({
                    conversationId: conversation.id,
                    userId: actor.userId,
                })
                .returning(),
        );
        const items = await db
            .insert(schema.rankingItemTable)
            .values(
                [0, 1].map((position) => ({
                    conversationId: conversation.id,
                    slugId: randomUUID().slice(0, 8),
                    isSeed: true,
                    authorId: actor.userId,
                    position,
                })),
            )
            .returning();
        const itemContents = await db
            .insert(schema.rankingItemContentTable)
            .values(
                items.map((item) => ({
                    rankingItemId: item.id,
                    conversationContentId: content.id,
                    title: `Statement ${item.position}`,
                })),
            )
            .returning();
        for (const itemContent of itemContents)
            await db
                .update(schema.rankingItemTable)
                .set({ currentContentId: itemContent.id })
                .where(
                    eq(schema.rankingItemTable.id, itemContent.rankingItemId),
                );
        if (method === "qv") {
            const response = first(
                await db
                    .insert(schema.qvResponseTable)
                    .values({
                        conversationId: conversation.id,
                        participantId: participant.id,
                        revision: 1,
                    })
                    .returning(),
            );
            const version = first(
                await db
                    .insert(schema.qvResponseVersionTable)
                    .values({
                        responseId: response.id,
                        conversationId: conversation.id,
                        statementSetRevision: 0,
                        allowOpposition: true,
                        creditsSpent: 9,
                    })
                    .returning(),
            );
            await db.insert(schema.qvAllocationTable).values({
                versionId: version.id,
                conversationId: conversation.id,
                itemId: first(itemContents).rankingItemId,
                contentId: first(itemContents).id,
                votes: 3,
            });
            await db
                .update(schema.qvResponseTable)
                .set({ currentVersionId: version.id })
                .where(eq(schema.qvResponseTable.id, response.id));
            await db.insert(schema.qvResponseCommandTable).values({
                responseId: response.id,
                commandId: randomUUID(),
                requestHash: "a".repeat(64),
                resultRevision: 1,
                resultVersionId: version.id,
            });
        } else {
            const choice = {
                best: first(items).slugId,
                worst: first(items.slice(1)).slugId,
                set: items.map((item) => item.slugId),
            };
            const response = first(
                await db
                    .insert(schema.comparisonResponseTable)
                    .values({
                        conversationId: conversation.id,
                        participantId: actor.userId,
                        comparisons: [choice],
                    })
                    .returning(),
            );
            await db.insert(schema.comparisonAnswerTable).values({
                comparisonResponseId: response.id,
                position: 0,
                bestSlugId: choice.best,
                worstSlugId: choice.worst,
                candidateSet: choice.set,
            });
            await db.insert(schema.comparisonUserEntityScoreTable).values({
                comparisonResponseId: response.id,
                entitySlugId: choice.best,
                score: 0.5,
                displayScore: 0.5,
                uncertaintyLeft: 0.1,
                uncertaintyRight: 0.1,
            });
        }
        const readNumericalState = async () => ({
            comparisonResponses: await db
                .select()
                .from(schema.comparisonResponseTable)
                .where(
                    eq(
                        schema.comparisonResponseTable.conversationId,
                        conversation.id,
                    ),
                ),
            comparisonAnswers: await db
                .select({ answer: schema.comparisonAnswerTable })
                .from(schema.comparisonAnswerTable)
                .innerJoin(
                    schema.comparisonResponseTable,
                    eq(
                        schema.comparisonResponseTable.id,
                        schema.comparisonAnswerTable.comparisonResponseId,
                    ),
                )
                .where(
                    eq(
                        schema.comparisonResponseTable.conversationId,
                        conversation.id,
                    ),
                ),
            personalScores: await db
                .select({ score: schema.comparisonUserEntityScoreTable })
                .from(schema.comparisonUserEntityScoreTable)
                .innerJoin(
                    schema.comparisonResponseTable,
                    eq(
                        schema.comparisonResponseTable.id,
                        schema.comparisonUserEntityScoreTable
                            .comparisonResponseId,
                    ),
                )
                .where(
                    eq(
                        schema.comparisonResponseTable.conversationId,
                        conversation.id,
                    ),
                ),
            qvResponses: await db
                .select({
                    id: schema.qvResponseTable.id,
                    revision: schema.qvResponseTable.revision,
                    currentVersionId: schema.qvResponseTable.currentVersionId,
                    deletedAt: schema.qvResponseTable.deletedAt,
                })
                .from(schema.qvResponseTable)
                .where(
                    eq(schema.qvResponseTable.conversationId, conversation.id),
                ),
            qvVersions: await db
                .select()
                .from(schema.qvResponseVersionTable)
                .where(
                    eq(
                        schema.qvResponseVersionTable.conversationId,
                        conversation.id,
                    ),
                ),
            qvAllocations: await db
                .select()
                .from(schema.qvAllocationTable)
                .where(
                    eq(
                        schema.qvAllocationTable.conversationId,
                        conversation.id,
                    ),
                ),
            qvCommands: await db
                .select({ command: schema.qvResponseCommandTable })
                .from(schema.qvResponseCommandTable)
                .innerJoin(
                    schema.qvResponseTable,
                    eq(
                        schema.qvResponseTable.id,
                        schema.qvResponseCommandTable.responseId,
                    ),
                )
                .where(
                    eq(schema.qvResponseTable.conversationId, conversation.id),
                ),
        });
        return { actor, conversation, participant, readNumericalState };
    }

    it.each([
        { method: "bws", isClosed: false },
        { method: "bws", isClosed: true },
        { method: "pairwise", isClosed: false },
        { method: "pairwise", isClosed: true },
        { method: "qv", isClosed: false },
        { method: "qv", isClosed: true },
    ] satisfies { method: "bws" | "pairwise" | "qv"; isClosed: boolean }[])(
        "preserves $method numerical sources through logical deletion (closed=$isClosed)",
        async ({ method, isClosed }) => {
            const f = await seedPrioritizationParticipation({
                method,
                isClosed,
            });
            const before = await f.readNumericalState();
            await deleteUserAccount({ db, userId: f.actor.userId });
            expect(await f.readNumericalState()).toEqual(before);
            const account = first(
                await db
                    .select()
                    .from(schema.userTable)
                    .where(eq(schema.userTable.id, f.actor.userId)),
            );
            expect(account.isDeleted).toBe(true);
            expect(
                await db.transaction(async (tx) => {
                    await tx
                        .select({ id: schema.userTable.id })
                        .from(schema.userTable)
                        .where(eq(schema.userTable.id, f.actor.userId))
                        .for("no key update");
                    return await findAccountParticipationSource({
                        db: tx,
                        userId: f.actor.userId,
                    });
                }),
            ).toBe(method === "qv" ? "qv_response" : "comparison_response");
            expect(
                first(
                    await db
                        .select()
                        .from(schema.conversationParticipantTable)
                        .where(
                            eq(
                                schema.conversationParticipantTable.id,
                                f.participant.id,
                            ),
                        ),
                ).userId,
            ).toBe(f.actor.userId);
            if (method === "qv")
                expect(
                    first(
                        await db
                            .select()
                            .from(schema.qvResponseTable)
                            .where(
                                eq(
                                    schema.qvResponseTable.conversationId,
                                    f.conversation.id,
                                ),
                            ),
                    ).accountHiddenAt,
                ).toEqual(account.deletionRequestedAt);
            const seeds = await db
                .select()
                .from(schema.rankingItemTable)
                .where(
                    eq(
                        schema.rankingItemTable.conversationId,
                        f.conversation.id,
                    ),
                );
            expect(
                seeds.every(
                    (item) =>
                        item.accountHiddenAt === null &&
                        item.currentContentId !== null,
                ),
            ).toBe(true);
        },
    );
    it("does not restore independently deleted statements or withdrawn votes", async () => {
        const fixture = await seed();
        const participant = first(
            await db
                .insert(schema.conversationParticipantTable)
                .values({
                    conversationId: first(
                        await db.select().from(schema.conversationTable),
                    ).id,
                    userId: fixture.userId,
                })
                .returning(),
        );
        await db.insert(schema.voteTable).values({
            authorId: fixture.userId,
            opinionId: fixture.opinionId,
            participantId: participant.id,
            withdrawnAt: new Date(),
            currentContentId: null,
        });
        await deleteUserAccount({ db, userId: fixture.userId });
        await db
            .update(schema.opinionTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.opinionTable.id, fixture.opinionId));
        expect(
            first(await db.select().from(schema.opinionTable)).accountHiddenAt,
        ).not.toBeNull();
        expect(
            first(await db.select().from(schema.voteTable)).withdrawnAt,
        ).not.toBeNull();
    });

    it("preserves frozen numerical inputs and finalized math across deletion", async () => {
        const fixture = await seed();
        const conversation = first(
            await db.select().from(schema.conversationTable),
        );
        const matrix = first(
            await db
                .insert(schema.analysisInputSnapshotTable)
                .values({
                    conversationId: conversation.id,
                    dataGeneration: 0,
                    inputHash: "a".repeat(64),
                    opinionCount: 1,
                    participantCount: 2,
                    voteCount: 2,
                    compression: "zstd",
                    payload: "AQIDBA==",
                })
                .returning(),
        );
        const snapshot = first(
            await db
                .insert(schema.analysisSnapshotTable)
                .values({
                    conversationId: conversation.id,
                    conversationContentId: conversation.currentContentId,
                    inputSnapshotId: matrix.id,
                    dataGeneration: 0,
                    computedAt: new Date(),
                })
                .returning(),
        );
        await db
            .update(schema.conversationTable)
            .set({
                isClosed: true,
                closedFinalizedAt: new Date(),
                closingTargetRevision: 0,
            })
            .where(eq(schema.conversationTable.id, conversation.id));
        const before = first(
            await db.select().from(schema.polisConversationConfigTable),
        );
        await deleteUserAccount({ db, userId: fixture.userId });
        expect(
            first(await db.select().from(schema.analysisInputSnapshotTable)),
        ).toEqual(matrix);
        expect(
            first(await db.select().from(schema.analysisSnapshotTable)),
        ).toEqual(snapshot);
        expect(
            first(await db.select().from(schema.polisConversationConfigTable)),
        ).toEqual(before);
    });

    it.each(["email", "phone", "passport"] as const)(
        "releases the %s credential immediately for a fresh identity",
        async (method) => {
            const fixture = await seed(method);
            expect(
                await deleteUserAccount({ db, userId: fixture.userId }),
            ).toEqual({ success: true });
            const userId = randomUUID();
            await db
                .insert(schema.userTable)
                .values({ id: userId, username: userId.slice(0, 20) });
            if (method === "phone") {
                const { phoneHash } = first(
                    await db.select().from(schema.phoneTable),
                );
                await db.insert(schema.phoneTable).values({
                    userId,
                    phoneHash,
                    lastTwoDigits: 78,
                    countryCallingCode: "33",
                    pepperVersion: 0,
                });
            } else if (method === "passport") {
                await db.insert(schema.zkPassportTable).values({
                    userId,
                    nullifier: "1",
                    citizenship: "FR",
                    sex: "F",
                });
            } else {
                await db
                    .insert(schema.emailTable)
                    .values({ userId, email: fixture.email, type: "primary" });
            }
            const opinion = first(await db.select().from(schema.opinionTable));
            expect(opinion.authorId).toBe(fixture.userId);
            expect(opinion.accountHiddenAt).not.toBeNull();
        },
    );
});
