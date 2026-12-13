import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq, getTableName, is, isNull } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { pushSchema } from "drizzle-kit/api-postgres";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import type postgres from "postgres";
import { createTestPostgres } from "./testPostgres.js";
import {
    englishPreferences,
    seedAnalysisFrame,
    seedOpinionGroupSpecs,
} from "./fixtures/analysisSnapshot.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../src/shared-backend/schema.js";
import { purgingAccount } from "./fixtures/purgingAccount.js";
import { unlinkAccountRetainedContributions } from "../src/shared-backend/deletionIdentity.js";
import { beginAccountPurge } from "../src/shared-backend/accountLifecycle.js";
import { retirePurgingAccountDeviceKeys } from "../src/shared-backend/deviceRetirement.js";
import { unlinkAccountSharedProvenance } from "../src/shared-backend/deletionProvenance.js";
import {
    createConversationEmailUpdateActionService,
    hashConversationEmailUpdateActionToken,
} from "../src/service/conversationEmailUpdateAction.js";
import { fetchAnalysisFrameOpinionListByFrameKey } from "../src/service/comment.js";
import {
    queueSourceInvalidationEvent,
    queueOpinionVoteCountsUpdatedEvent,
    queueConversationCommentStatsUpdatedEventsForViewSnapshots,
    fetchConversationAnalysisUpdatedEventForLatestViewSnapshot,
    fetchConversationRealtimeEventsAfterId,
    fetchRealtimeSubscriptionReplay,
    fetchRealtimeTopicEventsAfterId,
} from "../src/service/realtimeEventOutbox.js";
import { fetchConversationDisplayCountsByConversationId } from "../src/service/conversationDisplayCounts.js";
import { manageMappingResultsVisibility } from "../src/service/communityResultsVisibility.js";
import { readMappingReport } from "../src/service/mappingReport.js";
import {
    initializeRealtimeDispatch,
    fetchDeliveredEventUpperBound,
} from "../src/service/realtimeEventDispatch.js";
import { getComparisonResults } from "../src/service/comparison.js";
import { fetchRankingItems } from "../src/service/rankingItem.js";
import { setRetainedParticipantAccountHidden } from "../src/shared-backend/retainedParticipantEligibility.js";
import {
    QV_CREDIT_BUDGET,
    QV_RULE_VERSION,
    QV_ALGORITHM_VERSION,
} from "../src/shared/utils/qv.js";

const MATRIX =
    "KLUv/SDVhQMAogUTF5CnHQuBKA1MxYna2Iarao8jwiCt/1gCS7COuLEOrUA7bGlWATS074lkYQmKbAC+07DynzTfBtdm42d7ByQ/i41DK0za+ROdTe1qKg0AgBCsKq1qRU4YgORI0OeVwBUCykm+5mmjjG42ABXmEw==";
function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing deletion contract fixture");
    return row;
}

describe("purge-safe identity and source contracts", () => {
    const pg = createTestPostgres();
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    beforeAll(async () => {
        const { client: sqlClient, connection } = await pg.start({
            onnotice: () => undefined,
        });
        client = sqlClient;
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            const exported = await pushSchema(
                schema,
                drizzlePg({ client: pool }),
            );
            await exported.apply();
        } finally {
            await pool.end();
        }
        for (const contract of [
            "participant-unlink",
            "device-retirement",
            "retained-participant-eligibility",
            "ranking-account-source",
        ]) {
            await client.unsafe(
                readFileSync(
                    new URL(
                        `../scripts/prepare-${contract}-contract.sql`,
                        import.meta.url,
                    ),
                    "utf8",
                ),
            );
        }
        await client.unsafe(`
            CREATE TRIGGER vote_bind_conversation_participant BEFORE INSERT OR UPDATE OF author_id, opinion_id, participant_id ON vote FOR EACH ROW EXECUTE FUNCTION bind_conversation_participant();
            CREATE TRIGGER opinion_group_user_bind_conversation_participant BEFORE INSERT OR UPDATE OF user_id, candidate_id, participant_id ON opinion_group_user FOR EACH ROW EXECUTE FUNCTION bind_conversation_participant();
        `);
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

    async function seedUsers() {
        const owner = { id: randomUUID(), username: "first" };
        const other = { id: randomUUID(), username: "second" };
        await db.insert(schema.userTable).values([owner, other]);
        return { owner, other };
    }

    async function seedProject() {
        const { owner, other } = await seedUsers();
        const [project] = await db
            .insert(schema.projectTable)
            .values({
                slug: "purge-contract",
                title: "Project",
                directoryVisibility: "listed",
            })
            .returning();
        return { owner, other, project };
    }

    async function seed() {
        const { owner, other } = await seedUsers();
        const {
            project,
            conversation,
            content,
            spec,
            input,
            snapshot,
            candidate,
            view,
        } = await seedAnalysisFrame({
            db,
            slug: "purge001",
            matrix: {
                inputHash: "a".repeat(64),
                opinionCount: 1,
                voteCount: 2,
                payload: MATRIX,
            },
        });
        const [opinion] = await db
            .insert(schema.opinionTable)
            .values({
                slugId: "source01",
                authorId: owner.id,
                conversationId: conversation.id,
            })
            .returning();
        const [source] = await db
            .insert(schema.opinionContentTable)
            .values({
                opinionId: opinion.id,
                conversationContentId: content.id,
                content: "Private original",
                isEdited: true,
                editedByUserId: owner.id,
            })
            .returning();
        await db
            .update(schema.opinionTable)
            .set({ currentContentId: source.id })
            .where(eq(schema.opinionTable.id, opinion.id));
        const [group, secondGroup] = await db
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
        await db.insert(schema.opinionGroupUserTable).values([
            { candidateId: candidate.id, groupId: group.id, userId: owner.id },
            {
                candidateId: candidate.id,
                groupId: secondGroup.id,
                userId: other.id,
            },
        ]);
        const [frozenOpinion] = await db
            .insert(schema.analysisSnapshotOpinionTable)
            .values({
                analysisSnapshotId: snapshot.id,
                opinionId: opinion.id,
                opinionContentId: source.id,
                localOpinionIndex: 0,
                numAgrees: 1,
                numDisagrees: 1,
            })
            .returning();
        await db
            .insert(schema.opinionGroupCandidateOpinionMetricsTable)
            .values({
                candidateId: candidate.id,
                analysisSnapshotOpinionId: frozenOpinion.id,
                agreementRank: 1,
                groupAwareConsensusAgree: 0.8,
            });
        await db.insert(schema.opinionGroupOpinionStatsTable).values([
            {
                groupId: group.id,
                analysisSnapshotOpinionId: frozenOpinion.id,
                numAgrees: 1,
                numDisagrees: 0,
            },
            {
                groupId: secondGroup.id,
                analysisSnapshotOpinionId: frozenOpinion.id,
                numAgrees: 0,
                numDisagrees: 1,
            },
        ]);
        await db
            .insert(schema.conversationViewSnapshotCheckpointReasonTable)
            .values({
                conversationId: conversation.id,
                conversationViewSnapshotId: view.id,
                opinionGroupSpecId: spec.id,
                reason: "conversation_closed",
            });
        return {
            owner,
            other,
            project,
            conversation,
            opinion,
            candidate,
            group,
            input,
            snapshot,
            view,
            spec,
        };
    }

    async function markPurging(userId: string) {
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, userId));
    }

    function unlink(userId: string) {
        return db.transaction((tx) =>
            unlinkAccountRetainedContributions({ db: tx, userId }),
        );
    }
    it("does not admit legacy deletions without an acceptance timestamp", async () => {
        const fixture = await seedUsers();
        const deleted = first(
            await db
                .update(schema.userTable)
                .set({
                    isDeleted: true,
                    deletedAt: new Date(),
                    deletionReason: "account_deletion",
                })
                .where(eq(schema.userTable.id, fixture.owner.id))
                .returning(),
        );
        expect(
            await db.transaction((tx) =>
                beginAccountPurge({ db: tx, userId: deleted.id }),
            ),
        ).toBe(false);
        await expect(
            db
                .update(schema.userTable)
                .set({ purgeStartedAt: new Date() })
                .where(eq(schema.userTable.id, deleted.id)),
        ).rejects.toMatchObject({
            cause: { constraint_name: "user_account_deletion_check" },
        });
    });

    it("preserves numerical account-exclusion markers through irreversible unlinking", async () => {
        const f = await seed();
        const [comparisonConfig] = await db
            .insert(schema.rankingConversationConfigTable)
            .values({ rankingMode: "bws" })
            .returning();
        const [qvConfig] = await db
            .insert(schema.qvConfigTable)
            .values({})
            .returning();
        const [comparisonConversation] = await db
            .insert(schema.conversationTable)
            .values({
                slugId: "eligcmp1",
                projectId: f.project.id,
                conversationType: "prioritizing",
                prioritizationType: "comparisons",
                rankingConfigId: comparisonConfig.id,
            })
            .returning();
        const [qvConversation] = await db
            .insert(schema.conversationTable)
            .values({
                slugId: "eligqv01",
                projectId: f.project.id,
                conversationType: "prioritizing",
                prioritizationType: "qv",
                creditVotingConfigId: qvConfig.id,
            })
            .returning();
        const [comparisonInput] = await db
            .insert(schema.rankingInputSnapshotTable)
            .values({
                conversationId: comparisonConversation.id,
                comparisonMethod: "bws",
                scoringInputRevision: 0,
                algorithmVersion: 1,
                solidagoVersion: "test",
                pipelineConfig: {},
                participantCount: 1,
                itemCount: 0,
                answerCount: 0,
            })
            .returning();
        await db.insert(schema.rankingInputParticipantTable).values({
            inputSnapshotId: comparisonInput.id,
            participantIndex: 0,
        });
        await db.insert(schema.rankingInputParticipantEligibilityTable).values({
            inputSnapshotId: comparisonInput.id,
            participantIndex: 0,
            userId: f.owner.id,
        });
        const [calculation] = await db
            .insert(schema.qvCalculationTable)
            .values({
                conversationId: qvConversation.id,
                generation: 1,
            })
            .returning();
        const [qvInput] = await db
            .insert(schema.qvInputSnapshotTable)
            .values({
                calculationId: calculation.id,
                creditBudget: QV_CREDIT_BUDGET,
                creditPricing: "quadratic",
                allowOpposition: true,
                statementSetRevision: 0,
                ruleVersion: QV_RULE_VERSION,
                algorithmVersion: QV_ALGORITHM_VERSION,
                participantCount: 1,
            })
            .returning();
        await db.insert(schema.qvInputBallotTable).values({
            snapshotId: qvInput.id,
            ballotIndex: 0,
        });
        await db.insert(schema.qvInputBallotEligibilityTable).values({
            snapshotId: qvInput.id,
            ballotIndex: 0,
            userId: f.owner.id,
        });
        await db
            .insert(schema.analysisInputParticipantEligibilityTable)
            .values([
                {
                    inputSnapshotId: f.input.id,
                    participantIndex: 0,
                    userId: f.owner.id,
                },
                {
                    inputSnapshotId: f.input.id,
                    participantIndex: 1,
                    userId: f.other.id,
                },
            ]);
        await db.transaction(async (tx) => {
            await tx
                .select({ id: schema.userTable.id })
                .from(schema.userTable)
                .where(eq(schema.userTable.id, f.owner.id))
                .for("no key update");
            await setRetainedParticipantAccountHidden({
                db: tx,
                userId: f.owner.id,
            });
        });
        expect(
            first(
                await db
                    .select()
                    .from(schema.analysisInputParticipantEligibilityTable)
                    .where(
                        eq(
                            schema.analysisInputParticipantEligibilityTable
                                .userId,
                            f.owner.id,
                        ),
                    ),
            ).isAccountHidden,
        ).toBe(true);
        await markPurging(f.owner.id);
        await unlink(f.owner.id);
        const detached = first(
            await db
                .select()
                .from(schema.analysisInputParticipantEligibilityTable)
                .where(
                    isNull(
                        schema.analysisInputParticipantEligibilityTable.userId,
                    ),
                ),
        );
        expect(detached).toEqual({
            inputSnapshotId: f.input.id,
            participantIndex: 0,
            userId: null,
            isAccountHidden: true,
        });
        expect(
            first(
                await db
                    .select()
                    .from(schema.rankingInputParticipantEligibilityTable),
            ),
        ).toMatchObject({
            userId: null,
            isAccountHidden: true,
            participantIndex: 0,
        });
        expect(
            first(await db.select().from(schema.qvInputBallotEligibilityTable)),
        ).toMatchObject({
            userId: null,
            isAccountHidden: true,
            ballotIndex: 0,
        });
        await expect(
            db
                .update(schema.analysisInputParticipantEligibilityTable)
                .set({ userId: f.other.id })
                .where(
                    isNull(
                        schema.analysisInputParticipantEligibilityTable.userId,
                    ),
                ),
        ).rejects.toMatchObject({ cause: { code: "23514" } });
        expect(
            first(await db.select().from(schema.analysisInputSnapshotTable)),
        ).toEqual(f.input);
    });

    it("retains account-hidden ranking checkpoint text, then redacts explicit content deletion without changing numbers", async () => {
        const { owner, project } = await seedProject();
        const [spec] = await seedOpinionGroupSpecs({ db, keys: ["ranking"] });
        const [config] = await db
            .insert(schema.rankingConversationConfigTable)
            .values({ rankingMode: "bws" })
            .returning();
        const [conversation] = await db
            .insert(schema.conversationTable)
            .values({
                slugId: "rnkpurge",
                projectId: project.id,
                conversationType: "prioritizing",
                prioritizationType: "comparisons",
                rankingConfigId: config.id,
            })
            .returning();
        const [conversationContent] = await db
            .insert(schema.conversationContentTable)
            .values({ conversationId: conversation.id, title: "Ranking" })
            .returning();
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: conversationContent.id })
            .where(eq(schema.conversationTable.id, conversation.id));
        const [item] = await db
            .insert(schema.rankingItemTable)
            .values({
                slugId: "rankitem",
                conversationId: conversation.id,
                authorId: owner.id,
                isSeed: false,
                position: 0,
            })
            .returning();
        const [content] = await db
            .insert(schema.rankingItemContentTable)
            .values({
                rankingItemId: item.id,
                conversationContentId: conversationContent.id,
                title: "Private ranking statement",
                content:
                    "<div><strong>Private ranking statement</strong></div>Private body",
                contentPlainText: "Private ranking statement\nPrivate body",
                body: "Private body",
                bodyPlainText: "Private body",
                sourceLanguageCode: "en",
            })
            .returning();
        await db
            .update(schema.rankingItemTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.rankingItemTable.id, item.id));
        const [snapshot] = await db
            .insert(schema.rankingConversationStatsSnapshotTable)
            .values({
                conversationId: conversation.id,
                itemCount: 1,
                totalItemCount: 1,
                voteCount: 7,
                totalVoteCount: 7,
                participantCount: 3,
                totalParticipantCount: 3,
                scoringInputRevision: 0,
                isClosed: true,
            })
            .returning();
        const [result] = await db
            .insert(schema.rankingConversationStatsItemTable)
            .values({
                statsSnapshotId: snapshot.id,
                conversationId: conversation.id,
                rankingItemId: item.id,
                rankingItemContentId: content.id,
                lifecycleStatus: "active",
                score: 0.75,
                rank: 1,
                participantCount: 3,
                externalUrl: "https://example.com/private",
            })
            .returning();
        const request = {
            db,
            conversationSlugId: conversation.slugId,
            displayPreferences: {
                displayLanguage: "en",
                targetLanguage: "en",
                spokenLanguages: [],
                translationAllowed: false,
            },
            rankingStatsSnapshotId: snapshot.id,
        } satisfies Parameters<typeof getComparisonResults>[0];
        await db.insert(schema.conversationViewSnapshotTable).values({
            conversationId: conversation.id,
            conversationContentId: conversationContent.id,
            opinionGroupSpecId: spec.id,
            viewReason: "conversation_content_updated",
            isClosed: false,
            opinionCount: 1,
            totalOpinionCount: 1,
            voteCount: 0,
            totalVoteCount: 0,
            participantCount: 0,
            totalParticipantCount: 0,
            moderatedOpinionCount: 0,
            hiddenOpinionCount: 0,
            activatedAt: new Date(),
        });
        const ranking = async () =>
            first((await getComparisonResults(request)).rankings);
        expect((await ranking()).isDeleted).toBe(false);
        await db
            .update(schema.conversationTable)
            .set({ isClosed: true, closingTargetRevision: 0 })
            .where(eq(schema.conversationTable.id, conversation.id));
        await db
            .update(schema.userTable)
            .set({ isDeleted: true, deletedAt: new Date() })
            .where(eq(schema.userTable.id, owner.id));
        expect((await ranking()).isDeleted).toBe(true);
        // A project seed survives a missing administrator, but an explicit
        // legacy hiding marker still needs historical-retention permission.
        await db
            .update(schema.rankingItemTable)
            .set({ isSeed: true })
            .where(eq(schema.rankingItemTable.id, item.id));
        expect((await ranking()).isDeleted).toBe(false);
        await db
            .update(schema.rankingItemTable)
            .set({ accountHiddenAt: new Date() })
            .where(eq(schema.rankingItemTable.id, item.id));
        expect((await ranking()).isDeleted).toBe(true);
        await db
            .update(schema.rankingItemTable)
            .set({
                isSeed: false,
                accountHiddenAt: new Date(),
                accountHiddenContentRetained: true,
            })
            .where(eq(schema.rankingItemTable.id, item.id));
        const retained = await ranking();
        expect(
            first(
                await db.select().from(schema.rankingConversationConfigTable),
            ),
        ).toMatchObject({
            scoringInputRevision: config.scoringInputRevision + 1,
            scoringInvalidationRevision: config.scoringInputRevision + 1,
        });
        expect(
            first(
                await db
                    .select()
                    .from(schema.conversationTable)
                    .where(eq(schema.conversationTable.id, conversation.id)),
            ).closingTargetRevision,
        ).toBe(1);
        expect(retained).toMatchObject({
            isDeleted: false,
            itemSlugId: item.slugId,
            avgRank: 1,
            score: 0.75,
            participantCount: 3,
            displayContent: { translationControl: null },
        });
        expect(JSON.stringify(retained)).toContain("Private ranking statement");
        expect((await fetchRankingItems(request)).items).toEqual([]);
        await db.insert(schema.rankingItemContentTranslationTable).values({
            rankingItemContentId: content.id,
            displayLanguageCode: "fr",
            translatedTitle: "Proposition conservée",
            sourceLanguageCode: "en",
        });
        const translatedRequest = {
            ...request,
            displayPreferences: {
                ...request.displayPreferences,
                displayLanguage: "fr",
                targetLanguage: "fr",
                spokenLanguages: [],
                translationAllowed: true,
            } satisfies Parameters<
                typeof getComparisonResults
            >[0]["displayPreferences"],
        };
        expect(
            first((await getComparisonResults(translatedRequest)).rankings),
        ).toMatchObject({
            isDeleted: false,
            displayContent: {
                status: "available",
                mode: "translated",
                content: { content: "Proposition conservée" },
                translationControl: null,
            },
        });
        await db
            .update(schema.rankingItemTable)
            .set({
                accountHiddenAt: new Date(),
                authorId: null,
            })
            .where(eq(schema.rankingItemTable.id, item.id));
        expect(await ranking()).toEqual(retained);
        await db
            .update(schema.rankingItemTable)
            .set({
                deletedAt: new Date(),
                currentContentId: null,
            })
            .where(eq(schema.rankingItemTable.id, item.id));
        const redacted = await ranking();
        expect(
            first((await getComparisonResults(translatedRequest)).rankings)
                .displayContent,
        ).toBeNull();
        expect(redacted).toEqual({
            isDeleted: true,
            itemSlugId: item.slugId,
            displayContent: null,
            externalUrl: null,
            avgRank: 1,
            score: 0.75,
            participantCount: 3,
            lifecycleStatus: "active",
        });
        await expect(
            db
                .update(schema.rankingConversationStatsItemTable)
                .set({ rankingItemContentId: null })
                .where(
                    eq(schema.rankingConversationStatsItemTable.id, result.id),
                ),
        ).rejects.toMatchObject({ cause: { code: "23514" } });
        await db
            .update(schema.rankingConversationStatsItemTable)
            .set({ rankingItemContentId: null, externalUrl: null })
            .where(eq(schema.rankingConversationStatsItemTable.id, result.id));
        await db
            .update(schema.rankingItemTable)
            .set({
                currentContentId: null,
                accountHiddenAt: new Date(),
                authorId: null,
            })
            .where(eq(schema.rankingItemTable.id, item.id));
        await db
            .delete(schema.rankingItemContentTranslationTable)
            .where(
                eq(
                    schema.rankingItemContentTranslationTable
                        .rankingItemContentId,
                    content.id,
                ),
            );
        await db
            .delete(schema.rankingItemContentTable)
            .where(eq(schema.rankingItemContentTable.id, content.id));
        expect(await ranking()).toEqual(redacted);
        expect(
            first(
                await db
                    .select()
                    .from(schema.rankingConversationStatsSnapshotTable),
            ),
        ).toEqual(snapshot);
        expect(
            first(
                await db
                    .select()
                    .from(schema.rankingConversationStatsItemTable),
            ),
        ).toMatchObject({
            score: result.score,
            rank: result.rank,
            participantCount: result.participantCount,
        });
        const [retainedSeed] = await db
            .insert(schema.rankingItemTable)
            .values({
                slugId: "rankseed",
                conversationId: conversation.id,
                authorId: null,
                isSeed: true,
                position: 1,
            })
            .returning();
        const [seedContent] = await db
            .insert(schema.rankingItemContentTable)
            .values({
                rankingItemId: retainedSeed.id,
                conversationContentId: conversationContent.id,
                title: "Project-owned seed",
                content: "Project-owned seed",
                contentPlainText: "Project-owned seed",
            })
            .returning();
        await db
            .update(schema.rankingItemTable)
            .set({ currentContentId: seedContent.id })
            .where(eq(schema.rankingItemTable.id, retainedSeed.id));
        expect((await fetchRankingItems(request)).items).toHaveLength(1);
    });

    it("does not unlink an active account or skip private vote dependencies", async () => {
        const fixture = await seed();
        expect(await unlink(fixture.owner.id)).toEqual({
            status: "blocked",
            reason: "account_not_purging",
        });
        await markPurging(fixture.owner.id);
        await db.insert(schema.voteTable).values({
            authorId: fixture.owner.id,
            opinionId: fixture.opinion.id,
        });
        expect(await unlink(fixture.owner.id)).toEqual({
            status: "blocked",
            reason: "private_participation_remaining",
        });
        expect(
            first(await db.select().from(schema.opinionTable)).authorId,
        ).toBe(fixture.owner.id);
    });

    it("retains distinct numerical participants, matrices, metrics and checkpoints after account removal", async () => {
        const fixture = await seed();
        await db
            .update(schema.opinionTable)
            .set({
                accountHiddenAt: new Date(),
                accountHiddenContentRetained: true,
            })
            .where(eq(schema.opinionTable.id, fixture.opinion.id));
        const before = await db
            .select()
            .from(schema.opinionGroupUserTable)
            .orderBy(schema.opinionGroupUserTable.id);
        await markPurging(fixture.owner.id);
        expect(await unlink(fixture.owner.id)).toMatchObject({
            status: "progress",
            participants: 1,
            memberships: 1,
        });
        await db
            .delete(schema.userTable)
            .where(eq(schema.userTable.id, fixture.owner.id));
        const after = await db
            .select()
            .from(schema.opinionGroupUserTable)
            .orderBy(schema.opinionGroupUserTable.id);
        expect(after.map((row) => row.participantId)).toEqual(
            before.map((row) => row.participantId),
        );
        expect(new Set(after.map((row) => row.participantId)).size).toBe(2);
        expect(after.filter((row) => row.userId === null)).toHaveLength(1);
        expect(
            first(await db.select().from(schema.analysisInputSnapshotTable)),
        ).toEqual(fixture.input);
        expect(
            first(await db.select().from(schema.analysisSnapshotTable)),
        ).toEqual(fixture.snapshot);
        expect(
            first(await db.select().from(schema.conversationViewSnapshotTable)),
        ).toEqual(fixture.view);
        const list = await fetchAnalysisFrameOpinionListByFrameKey({
            db,
            conversationSlugId: fixture.conversation.slugId,
            frameKey: {
                mode: "checkpoint",
                conversationViewSnapshotId: fixture.view.id,
                analysisSnapshotId: fixture.snapshot.id,
                candidateId: fixture.candidate.id,
            },
            kind: "agreements",
            resolveDisplayContentPreferences: englishPreferences,
        });
        expect(list.items).toHaveLength(1);
        expect(list.items[0].content).toMatchObject({
            status: "visible",
            html: "Private original",
            displayContent: { translationControl: null },
        });
        expect(list.items[0].username).toBeUndefined();
        expect(list.items[0].createdAt).toBeUndefined();
        expect(
            list.items[0].clustersStats.every(
                (stats) => stats.isAuthorInCluster === undefined,
            ),
        ).toBe(true);
        expect(list.items[0].numAgrees).toBe(1);
        expect(list.items[0].numDisagrees).toBe(1);
    });

    it("keeps project-owned seed text usable without its administering author", async () => {
        const fixture = await seed();
        await db
            .update(schema.opinionTable)
            .set({ isSeed: true })
            .where(eq(schema.opinionTable.id, fixture.opinion.id));
        await markPurging(fixture.owner.id);
        await unlink(fixture.owner.id);
        await db
            .delete(schema.userTable)
            .where(eq(schema.userTable.id, fixture.owner.id));
        expect(
            first(await db.select().from(schema.opinionTable)).authorId,
        ).toBeNull();
        expect(
            first(await db.select().from(schema.opinionContentTable)).isEdited,
        ).toBe(true);
    });

    it("rejects cross-account participant pointers and reattachment after detachment", async () => {
        const fixture = await seed();
        const other = first(
            await db
                .select()
                .from(schema.conversationParticipantTable)
                .where(
                    eq(
                        schema.conversationParticipantTable.userId,
                        fixture.other.id,
                    ),
                ),
        );
        await expect(
            db.insert(schema.voteTable).values({
                authorId: fixture.owner.id,
                opinionId: fixture.opinion.id,
                participantId: other.id,
            }),
        ).rejects.toMatchObject({ cause: { code: "23514" } });
        await markPurging(fixture.owner.id);
        await unlink(fixture.owner.id);
        const ownerMembership = first(
            await db
                .select()
                .from(schema.opinionGroupUserTable)
                .where(isNull(schema.opinionGroupUserTable.userId)),
        );
        if (ownerMembership.participantId === null)
            throw new Error("Missing original participant");
        await expect(
            db
                .update(schema.conversationParticipantTable)
                .set({ userId: fixture.other.id })
                .where(
                    eq(
                        schema.conversationParticipantTable.id,
                        ownerMembership.participantId,
                    ),
                ),
        ).rejects.toMatchObject({ cause: { code: "23514" } });
        await expect(
            db
                .update(schema.opinionGroupUserTable)
                .set({ userId: fixture.other.id })
                .where(eq(schema.opinionGroupUserTable.id, ownerMembership.id)),
        ).rejects.toMatchObject({ cause: { code: "23514" } });
    });

    it("preserves retired signing keys without retaining an account association", async () => {
        const fixture = await seedUsers();
        await db.insert(schema.deviceTable).values({
            didWrite: "did:key:retired-contract",
            userId: fixture.owner.id,
            userAgent: "test",
            sessionExpiry: new Date(0),
        });
        expect(
            await db.transaction(
                async (tx) =>
                    await retirePurgingAccountDeviceKeys({
                        db: tx,
                        userId: fixture.owner.id,
                    }),
            ),
        ).toBe(0);
        await markPurging(fixture.owner.id);
        expect(
            await db.transaction(
                async (tx) =>
                    await retirePurgingAccountDeviceKeys({
                        db: tx,
                        userId: fixture.owner.id,
                    }),
            ),
        ).toBe(1);
        await db
            .delete(schema.deviceTable)
            .where(eq(schema.deviceTable.userId, fixture.owner.id));
        await expect(
            db.insert(schema.deviceTable).values({
                didWrite: "did:key:retired-contract",
                userId: fixture.other.id,
                userAgent: "test",
                sessionExpiry: new Date(),
            }),
        ).rejects.toMatchObject({ cause: { code: "23514" } });
        const { retiredAt, ...key } = first(
            await db.select().from(schema.retiredDeviceKeyTable),
        );
        expect(retiredAt).toBeInstanceOf(Date);
        expect(key).toEqual({ didWrite: "did:key:retired-contract" });
    });

    it("keeps another recipient's action link valid after sender credentials/account removal", async () => {
        const fixture = await seedProject();
        const now = new Date(Math.floor(Date.now() / 1000) * 1000);
        const [senderEmail] = await db
            .insert(schema.emailTable)
            .values({
                userId: fixture.owner.id,
                email: "sender@example.org",
                type: "primary",
            })
            .returning();
        const [recipientEmail] = await db
            .insert(schema.emailTable)
            .values({
                userId: fixture.other.id,
                email: "recipient@example.org",
                type: "primary",
            })
            .returning();
        const [organization] = await db
            .insert(schema.organizationTable)
            .values({
                slug: "org",
                displayName: "Organization",
                defaultLanguageCode: "en",
                directoryVisibility: "listed",
                isFullImagePath: false,
            })
            .returning();
        const [entitlement] = await db
            .insert(schema.premiumFeatureEntitlementTable)
            .values({
                organizationId: organization.id,
                feature: "conversation_email_update",
                startsAt: now,
            })
            .returning();
        const [update] = await db
            .insert(schema.conversationEmailUpdateTable)
            .values({
                projectId: fixture.project.id,
                scopeKind: "listed_project",
                createdByUserId: fixture.owner.id,
                authorizingOrganizationId: organization.id,
                authorizingPremiumFeatureId: entitlement.id,
                projectTitleSnapshot: "Project",
                replyToNameSnapshot: "Project",
                replyToEmailSnapshot: "project@example.org",
                subject: "Update",
                bodyHtml: "<p>Update</p>",
                bodyPlainText: "Update",
                createdAt: now,
                reviewExpiresAt: new Date(now.getTime() + 86_400_000),
                templateVersion: "1",
                participantPreferenceScopeSnapshot: "project",
                brandingSnapshot: { name: "Agora", palette: "blue" },
                reviewTestEmailCredentialId: senderEmail.id,
                reviewTestEmailSnapshot: senderEmail.email,
            })
            .returning();
        const [test] = await db
            .insert(schema.conversationEmailUpdateTestAttemptTable)
            .values({
                updateId: update.id,
                requestedByUserId: fixture.owner.id,
                destinationEmailCredentialId: senderEmail.id,
                destinationEmailSnapshot: senderEmail.email,
                status: "provider_accepted",
                providerMessageId: "accepted-test",
                authorizedAt: now,
                finishedAt: now,
            })
            .returning();
        const [delivery] = await db
            .insert(schema.conversationEmailUpdateDeliveryTable)
            .values({
                updateId: update.id,
                projectId: fixture.project.id,
                acceptedTestAttemptId: test.id,
                acceptedByUserId: fixture.owner.id,
                status: "completed",
                participantPreferenceScope: "project",
                audienceCutoffAt: now,
                displayedParticipantEstimate: 1,
                acceptanceParticipantEstimate: 1,
                materializedParticipantCount: 1,
                requiredOwnerCopyCount: 1,
                acceptedAt: now,
                materializedAt: now,
                completedAt: now,
            })
            .returning();
        const [recipient] = await db
            .insert(schema.conversationEmailUpdateRecipientTable)
            .values({
                deliveryId: delivery.id,
                userId: fixture.other.id,
                kind: "participant",
                status: "provider_accepted",
                materializedEmailCredentialId: recipientEmail.id,
                materializedEmailSnapshot: recipientEmail.email,
                displayLanguage: "en",
                attemptCount: 1,
                providerAcceptedAt: now,
            })
            .returning();
        const [attempt] = await db
            .insert(schema.conversationEmailUpdateDeliveryAttemptTable)
            .values({
                recipientId: recipient.id,
                attemptNumber: 1,
                leaseToken: randomUUID(),
                emailCredentialId: recipientEmail.id,
                emailSnapshot: recipientEmail.email,
                outcome: "provider_accepted",
                providerMessageId: "accepted-recipient",
                authorizedAt: now,
                finishedAt: now,
            })
            .returning();
        const token = "0123456789abcdef0123456789abcdef01234567890";
        await db.insert(schema.conversationEmailUpdateActionTokenTable).values({
            tokenHash: hashConversationEmailUpdateActionToken(token),
            attemptPublicId: attempt.publicId,
            action: "unsubscribe_project",
            expiresAt: new Date(now.getTime() + 86_400_000),
        });
        const actions = createConversationEmailUpdateActionService({ db });
        const before = await actions.resolve({ token });
        expect(before.success).toBe(true);
        await db
            .update(schema.userTable)
            .set(purgingAccount(now))
            .where(eq(schema.userTable.id, fixture.owner.id));
        expect(
            await db.transaction(
                async (tx) =>
                    await unlinkAccountSharedProvenance({
                        db: tx,
                        userId: fixture.owner.id,
                    }),
            ),
        ).toMatchObject({ status: "progress", updated: 3 });
        await db
            .delete(schema.emailTable)
            .where(eq(schema.emailTable.id, senderEmail.id));
        await db
            .delete(schema.userTable)
            .where(eq(schema.userTable.id, fixture.owner.id));
        expect(await actions.resolve({ token })).toEqual(before);
        expect(
            first(
                await db
                    .select()
                    .from(schema.conversationEmailUpdateTestAttemptTable),
            ),
        ).toMatchObject({
            requestedByUserId: null,
            destinationEmailCredentialId: null,
            destinationEmailSnapshot: null,
            senderPurgedAt: now,
        });
        expect(await actions.unsubscribe({ token })).toEqual({ success: true });
        expect(
            first(
                await db
                    .select()
                    .from(
                        schema.conversationEmailUpdateUserProjectPreferenceTable,
                    ),
            ),
        ).toMatchObject({
            userId: fixture.other.id,
            projectId: fixture.project.id,
            enabled: false,
        });
    });

    it("does not detach a participant until every bounded historical membership batch is unlinked", async () => {
        const fixture = await seed();
        const old = first(
            await db
                .select()
                .from(schema.opinionGroupUserTable)
                .where(
                    eq(schema.opinionGroupUserTable.userId, fixture.owner.id),
                ),
        );
        if (old.participantId === null)
            throw new Error("Missing original participant");
        const [input] = await db
            .insert(schema.analysisInputSnapshotTable)
            .values({
                conversationId: fixture.conversation.id,
                dataGeneration: 2,
                inputHash: "b".repeat(64),
                opinionCount: 1,
                participantCount: 2,
                voteCount: 2,
                compression: "zstd",
                payload: MATRIX,
            })
            .returning();
        const [snapshot] = await db
            .insert(schema.analysisSnapshotTable)
            .values({
                conversationId: fixture.conversation.id,
                inputSnapshotId: input.id,
                dataGeneration: 2,
                computedAt: new Date(),
            })
            .returning();
        const [result] = await db
            .insert(schema.analysisSnapshotResultTable)
            .values({
                conversationId: fixture.conversation.id,
                analysisSnapshotId: snapshot.id,
                opinionGroupSpecId: fixture.spec.id,
                outcome: "success",
            })
            .returning();
        const [candidate] = await db
            .insert(schema.opinionGroupCandidateTable)
            .values({
                snapshotResultId: result.id,
                opinionGroupVariantId: fixture.candidate.opinionGroupVariantId,
                scopeId: fixture.group.scopeId,
                outcome: "success",
            })
            .returning();
        const [group] = await db
            .insert(schema.opinionGroupTable)
            .values({
                candidateId: candidate.id,
                scopeId: fixture.group.scopeId,
                key: "0",
                externalId: 0,
                numUsers: 1,
            })
            .returning();
        await db.insert(schema.opinionGroupUserTable).values({
            candidateId: candidate.id,
            groupId: group.id,
            userId: fixture.owner.id,
        });
        await markPurging(fixture.owner.id);
        const batch = async () =>
            await db.transaction(
                async (tx) =>
                    await unlinkAccountRetainedContributions({
                        db: tx,
                        userId: fixture.owner.id,
                        limit: 1,
                    }),
            );
        expect(await batch()).toMatchObject({
            status: "progress",
            participants: 0,
            memberships: 1,
        });
        expect(
            first(
                await db
                    .select()
                    .from(schema.conversationParticipantTable)
                    .where(
                        eq(
                            schema.conversationParticipantTable.id,
                            old.participantId,
                        ),
                    ),
            ).userId,
        ).toBe(fixture.owner.id);
        expect(await batch()).toMatchObject({
            status: "progress",
            participants: 1,
            memberships: 1,
        });
        expect(await batch()).toEqual({
            status: "progress",
            participants: 0,
            memberships: 0,
            sources: 0,
        });
        expect(
            first(
                await db
                    .select()
                    .from(schema.analysisInputSnapshotTable)
                    .where(
                        eq(
                            schema.analysisInputSnapshotTable.id,
                            fixture.input.id,
                        ),
                    ),
            ),
        ).toEqual(fixture.input);
    });

    it("requires a project capability to read restricted Mapping analysis", async () => {
        const { conversation, owner, other } = await seed();
        const [organization] = await db
            .insert(schema.organizationTable)
            .values({
                slug: "mapping-visibility",
                displayName: "Mapping visibility",
                defaultLanguageCode: "en",
                directoryVisibility: "unlisted",
                isFullImagePath: false,
            })
            .returning();
        await db.insert(schema.projectOrganizationOwnershipTable).values({
            projectId: conversation.projectId,
            organizationId: organization.id,
        });
        await db.insert(schema.organizationMembershipTable).values({
            organizationId: organization.id,
            userId: owner.id,
            role: "manager",
        });
        const scope = {
            db,
            conversationSlugId: conversation.slugId,
            displayLanguage: "en",
            resolveDisplayContentPreferences: englishPreferences,
        } satisfies Omit<Parameters<typeof readMappingReport>[0], "audience">;
        const change = {
            expected: "everyone",
            visibility: "facilitators_only",
        } as const;
        const visibilityScope = { db, conversationSlugId: conversation.slugId };
        await expect(
            manageMappingResultsVisibility({
                ...visibilityScope,
                userId: other.id,
                change,
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            manageMappingResultsVisibility({
                ...visibilityScope,
                userId: owner.id,
                change,
            }),
        ).resolves.toEqual({ visibility: "facilitators_only" });
        await expect(
            readMappingReport({
                ...scope,
                audience: { kind: "management", userId: other.id },
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            readMappingReport({
                ...scope,
                audience: { kind: "management", userId: owner.id },
            }),
        ).resolves.toMatchObject({
            kind: "report",
            frame: { groups: { "0": { numUsers: 1 }, "1": { numUsers: 1 } } },
        });
        await expect(
            readMappingReport({
                ...scope,
                audience: { kind: "participant", userId: owner.id },
            }),
        ).resolves.toEqual({ kind: "restricted", reason: "facilitators_only" });
    });

    it("keeps activity totals and cursors but hides statement breakdowns after reopening", async () => {
        const { conversation, opinion, view } = await seed();
        const conversationSlugId = conversation.slugId;
        const activity = eq(schema.conversationTable.id, conversation.id);
        const initialRead = { db, conversationSlugId };
        await db
            .update(schema.conversationTable)
            .set({ communityResultsVisibility: "while_closed", isClosed: true })
            .where(activity);

        const event =
            await fetchConversationAnalysisUpdatedEventForLatestViewSnapshot(
                initialRead,
            );
        expect(event).toMatchObject({ participantCount: 2, voteCount: 2 });
        await db.insert(schema.realtimeEventOutboxTable).values({
            eventType: "conversation_analysis_updated",
            payload: event,
        });
        const queueBreakdowns = async () => {
            await queueOpinionVoteCountsUpdatedEvent({
                ...initialRead,
                opinionIds: [opinion.id],
            });
            await queueConversationCommentStatsUpdatedEventsForViewSnapshots({
                db,
                conversationViewSnapshotIds: [view.id],
                changedOpinionIds: [opinion.id],
            });
        };
        await queueBreakdowns();
        await initializeRealtimeDispatch(db);
        const upperBound = await fetchDeliveredEventUpperBound(db);
        const replay = () =>
            fetchConversationRealtimeEventsAfterId({
                ...initialRead,
                lastEventId: 0,
                upperBound,
                limit: 100,
            });
        const counts = async () =>
            (
                await fetchConversationDisplayCountsByConversationId({
                    db,
                    conversationIds: [conversation.id],
                })
            ).get(conversation.id);

        expect(await replay()).toMatchObject([
            { id: 1, event: "conversation_analysis_updated" },
            {
                id: 2,
                event: "opinion_vote_counts_updated",
                data: {
                    opinionVoteCounts: [{ opinionSlugId: opinion.slugId }],
                },
            },
        ]);
        expect(await counts()).toMatchObject({
            participantCount: 2,
            voteCount: 2,
        });

        await db
            .update(schema.conversationTable)
            .set({ isClosed: false })
            .where(activity);
        expect(
            await fetchConversationAnalysisUpdatedEventForLatestViewSnapshot(
                initialRead,
            ),
        ).toMatchObject({
            participantCount: 2,
            voteCount: 2,
        });
        expect(await replay()).toMatchObject([
            { id: 1, event: "conversation_analysis_updated" },
            {
                id: 2,
                event: "opinion_vote_counts_updated",
                data: { opinionVoteCounts: [] },
            },
        ]);
        await queueBreakdowns();
        const pending = await db
            .select()
            .from(schema.realtimeEventOutboxTable)
            .where(isNull(schema.realtimeEventOutboxTable.deliveryId));
        expect(pending).toMatchObject([
            {
                eventType: "conversation_comment_stats_updated",
                payload: { voteCount: 2, opinionVoteCounts: [] },
            },
        ]);
        expect(await counts()).toMatchObject({
            opinionCount: 1,
            participantCount: 2,
            totalParticipantCount: 2,
            voteCount: 2,
            totalVoteCount: 2,
        });
    });

    it("advances past a full page of restricted deliveries shared by slug and topic", async () => {
        const { conversation, opinion, view } = await seed();
        const conversationSlugId = conversation.slugId;
        const topic = `conversation:${conversationSlugId}`;
        const activity = eq(schema.conversationTable.id, conversation.id);
        await db
            .update(schema.conversationTable)
            .set({ communityResultsVisibility: "everyone" })
            .where(activity);
        await queueConversationCommentStatsUpdatedEventsForViewSnapshots({
            db,
            conversationViewSnapshotIds: [view.id],
            changedOpinionIds: [opinion.id],
        });
        const stats = first(
            await db.select().from(schema.realtimeEventOutboxTable),
        );
        expect(stats.payload).toMatchObject({
            opinionVoteCounts: [{ opinionSlugId: opinion.slugId }],
        });
        await queueOpinionVoteCountsUpdatedEvent({
            db,
            conversationSlugId,
            opinionIds: [opinion.id],
        });
        const vote = first(
            await db
                .select()
                .from(schema.realtimeEventOutboxTable)
                .where(
                    eq(
                        schema.realtimeEventOutboxTable.eventType,
                        "opinion_vote_counts_updated",
                    ),
                ),
        );
        const votes = await db
            .insert(schema.realtimeEventOutboxTable)
            .values(
                Array.from({ length: 99 }, () => ({
                    eventType: vote.eventType,
                    payload: vote.payload,
                })),
            )
            .returning({ id: schema.realtimeEventOutboxTable.id });
        await db.insert(schema.realtimeEventOutboxTopicTable).values(
            [stats, vote, ...votes].map(({ id }) => ({
                eventId: id,
                topic,
            })),
        );
        await queueSourceInvalidationEvent(db);
        await initializeRealtimeDispatch(db);
        const upperBound = await fetchDeliveredEventUpperBound(db);
        await db
            .update(schema.conversationTable)
            .set({
                communityResultsVisibility: "facilitators_only",
                isClosed: true,
            })
            .where(activity);
        const replay = await fetchRealtimeSubscriptionReplay({
            db,
            subscription: { conversationSlugId, topics: [topic] },
            lastEventId: 0,
        });
        if (!("events" in replay)) throw new Error(replay.reason);
        expect(replay.events.map(({ id }) => id)).toEqual(
            Array.from({ length: 102 }, (_, index) => index + 1),
        );
        expect(replay.events[0]).toMatchObject({
            event: "conversation_comment_stats_updated",
            data: { voteCount: 2, opinionVoteCounts: [] },
        });
        for (const event of replay.events.slice(1, -1)) {
            expect(event.data).toMatchObject({ opinionVoteCounts: [] });
        }
        expect(replay.events.at(-1)).toMatchObject({
            id: upperBound,
            event: "resync_required",
            data: { reason: "sources_changed" },
        });
    });

    it("replays content-free descendant invalidation even without a topic subscription", async () => {
        await queueSourceInvalidationEvent(db);
        await initializeRealtimeDispatch(db);
        const upperBound = await fetchDeliveredEventUpperBound(db);
        expect(
            await fetchRealtimeTopicEventsAfterId({
                db,
                topics: [],
                lastEventId: 0,
                upperBound,
                limit: 100,
            }),
        ).toEqual([
            {
                id: 1,
                event: "resync_required",
                data: { cursor: "delivery:1", reason: "sources_changed" },
            },
        ]);
    });
});
