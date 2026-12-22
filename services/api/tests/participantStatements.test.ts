import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { pushTestSchema } from "./pushTestSchema.js";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import * as languageMetadata from "../src/service/contentLanguageMetadata.js";
import * as schema from "../src/shared-backend/schema.js";
import { Dto } from "../src/shared/types/dto.js";
import { createComparisonStatement } from "../src/service/comparisonStatements.js";
import { readComparisonBallot } from "../src/service/comparisonBallot.js";
import { withParticipantStatementAdmission } from "../src/service/participantStatementAdmission.js";
import { participantStatementRemoval } from "../src/service/participantStatementRemoval.js";
import { fetchCurrentConversationTypeSettings } from "../src/service/conversationTypeConfig.js";
import { updateConversation } from "../src/service/postEdit.js";
import { postNewOpinion } from "../src/service/comment.js";
import { changeManagedMappingOpinion } from "../src/service/mappingModeration.js";
import { deleteUserAccount } from "../src/service/account.js";
import { mergeGuestIntoVerifiedUser } from "../src/service/merge.js";
import {
    saveContributionSubmission,
    readContributionSubmissions,
    changeContributionSubmission,
    approveContributionSubmission,
} from "../src/service/contributionSubmissions.js";
import { readModerationFeed } from "../src/service/moderationFeed.js";
import {
    applyModeration,
    liftRestriction,
    listRestrictions,
    moderationOutcome,
    previewModeration,
} from "../src/service/participantModeration.js";
import {
    checkConversationParticipation,
    resolveConversationParticipation,
} from "../src/service/participationGate.js";
import { conversationParticipationPolicy } from "../src/service/preModerationPolicy.js";
import { createConversationViewSnapshotsFromCurrentState } from "../src/service/conversationViewSnapshot.js";
import { seedOpinionGroupSpecs } from "./fixtures/analysisSnapshot.js";
import { readParticipantFeedback } from "../src/service/participantFeedback.js";
import {
    getInbox,
    getNotifications,
    markNotificationsAsRead,
} from "../src/service/notification.js";
import {
    fetchModerationReportByPostSlugId,
    moderateByPostSlugId,
    withdrawModerationReportByPostSlugId,
} from "../src/service/moderation.js";
import { notifyLinkedConversationParticipants } from "../src/service/followUpNotification.js";
import { readNotificationDecision } from "../src/service/notificationDecision.js";
import {
    readReviews,
    reviewDecision,
} from "../src/service/abuseReport/facilitatorReview.js";
import {
    readReportOutcome,
    submitReport,
} from "../src/service/abuseReport/submission.js";
import { createVoteBufferMock } from "./fixtures/voteBuffer.js";
import { createTestPostgres } from "./testPostgres.js";
import { waitForBlockedQueries } from "./waitForBlockedQueries.js";

function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing statement fixture");
    return row;
}
function barrier() {
    let resolve = () => {};
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

describe("participant statement policy", () => {
    afterEach(() => vi.restoreAllMocks());
    const databaseName = "participant_statements";
    const pg = createTestPostgres(databaseName);
    let db: PostgresJsDatabase;
    beforeAll(async () => {
        const { client, connection } = await pg.start({
            max: 8,
            onnotice: () => undefined,
        });
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
        } finally {
            await pool.end();
        }
    }, 120_000);
    afterAll(pg.stop);

    async function fixture(family: "polis" | "bws" | "pairwise" | "qv") {
        const userId = randomUUID();
        const didWrite = `did:key:statement-${userId}`;
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: userId.slice(0, 20) });
        await db.insert(schema.deviceTable).values({
            userId,
            didWrite,
            userAgent: "statement tests",
            sessionExpiry: new Date("2100-01-01"),
        });
        const project = first(
            await db
                .insert(schema.projectTable)
                .values({
                    slug: randomUUID().slice(0, 8),
                    title: "Statement tests",
                    directoryVisibility: "listed",
                })
                .returning(),
        );
        const projectContent = first(
            await db
                .insert(schema.projectContentTable)
                .values({ projectId: project.id, title: project.title })
                .returning({ id: schema.projectContentTable.id }),
        );
        await db
            .update(schema.projectTable)
            .set({ currentContentId: projectContent.id })
            .where(eq(schema.projectTable.id, project.id));
        const organization = first(
            await db
                .insert(schema.organizationTable)
                .values({
                    slug: randomUUID().slice(0, 8),
                    displayName: "Statement tests",
                    defaultLanguageCode: "en",
                    isFullImagePath: false,
                    directoryVisibility: "listed",
                })
                .returning(),
        );
        await db
            .insert(schema.projectOrganizationOwnershipTable)
            .values({ projectId: project.id, organizationId: organization.id });
        const polisConfig =
            family === "polis"
                ? first(
                      await db
                          .insert(schema.polisConversationConfigTable)
                          .values({})
                          .returning(),
                  )
                : undefined;
        const comparisonConfig =
            family === "bws" || family === "pairwise"
                ? first(
                      await db
                          .insert(schema.rankingConversationConfigTable)
                          .values({ rankingMode: family })
                          .returning(),
                  )
                : undefined;
        const qvConfig =
            family === "qv"
                ? first(
                      await db
                          .insert(schema.qvConfigTable)
                          .values({})
                          .returning(),
                  )
                : undefined;
        const conversation = first(
            await db
                .insert(schema.conversationTable)
                .values({
                    slugId: randomUUID().slice(0, 8),
                    projectId: project.id,
                    participationMode: "guest",
                    conversationType:
                        family === "polis" ? "polis" : "prioritizing",
                    prioritizationType:
                        family === "polis"
                            ? undefined
                            : family === "qv"
                              ? "qv"
                              : "comparisons",
                    polisConfigId: polisConfig?.id,
                    rankingConfigId: comparisonConfig?.id,
                    creditVotingConfigId: qvConfig?.id,
                })
                .returning(),
        );
        const content = first(
            await db
                .insert(schema.conversationContentTable)
                .values({
                    conversationId: conversation.id,
                    title: "Statement tests",
                })
                .returning(),
        );
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.conversationTable.id, conversation.id));
        const context = {
            db,
            didWrite,
            userAgent: "statement tests",
            now: new Date(),
            currentDisplayLanguage: "en" as const,
            conversationSlugId: conversation.slugId,
            family:
                family === "polis"
                    ? ("polis" as const)
                    : ("comparisons" as const),
        };
        const submit = ({
            statementBody = "<p>Improve public transit</p>",
            author = didWrite,
        } = {}) =>
            createComparisonStatement({
                ...context,
                didWrite: author,
                request: {
                    conversationSlugId: conversation.slugId,
                    statementBody,
                },
                googleCloudCredentials: undefined,
                valkey: undefined,
            });
        const edit = (
            participantStatementsChange:
                | { expectedEnabled: boolean; enabled: boolean }
                | undefined,
        ) =>
            updateConversation({
                db,
                voteBuffer: createVoteBufferMock(),
                userId,
                data: Dto.updateConversationRequest.parse({
                    conversationSlugId: conversation.slugId,
                    conversationTitle: content.title,
                    isIndexed: true,
                    participationMode: "guest",
                    conversationTypeConfig:
                        family === "polis"
                            ? {
                                  conversationType: "polis",
                                  votingPresentation: "list",
                              }
                            : family === "qv"
                              ? {
                                    conversationType: "prioritizing",
                                    prioritizationType: "qv",
                                    creditPricing: "quadratic",
                                    allowOpposition: true,
                                }
                              : {
                                    conversationType: "prioritizing",
                                    prioritizationType: "comparisons",
                                    comparisonMethod: family,
                                },
                    participantStatementsChange,
                }),
            });
        return {
            userId,
            organizationId: organization.id,
            conversation,
            conversationContentId: content.id,
            polisConfig,
            comparisonConfig,
            qvConfig,
            context,
            submit,
            edit,
        };
    }

    it.each(["polis", "bws", "pairwise", "qv"] as const)(
        "projects the correct database default for %s",
        async (family) => {
            const f = await fixture(family);
            const settings = await fetchCurrentConversationTypeSettings({
                db,
                conversationId: f.conversation.id,
            });
            expect(settings.participantStatements).toEqual(
                family === "qv"
                    ? { supported: false }
                    : { supported: true, enabled: family === "polis" },
            );
            expect("allowParticipantStatements" in schema.qvConfigTable).toBe(
                false,
            );
        },
    );

    it("notifies each linked activity participant once and hides a deleted destination", async () => {
        const source = await fixture("polis");
        const other = await fixture("polis");
        const target = await fixture("bws");
        const polisConfigId = source.conversation.polisConfigId;
        if (polisConfigId === null)
            throw new Error("Missing Mapping configuration");
        await db.insert(schema.opinionSubmissionTable).values(
            [source.userId, other.userId, other.userId].map((authorId) => ({
                conversationId: source.conversation.id,
                polisConfigId,
                authorId,
                slugId: randomUUID().replaceAll("-", "").slice(0, 22),
                content: "<p>Suggestion</p>",
            })),
        );
        await db.transaction(async (tx) => {
            await notifyLinkedConversationParticipants({
                tx,
                sourceConversationId: source.conversation.id,
                targetConversationId: target.conversation.id,
            });
        });
        const inbox = async (userId: string) =>
            Dto.fetchInboxResponse.parse(
                await getInbox({ db, userId, lastSlugId: undefined }),
            ).notificationList;
        const expected = [
            {
                type: "follow_up_published",
                isRead: false,
                target: { conversationSlugId: target.conversation.slugId },
            },
        ];
        expect(await inbox(source.userId)).toMatchObject(expected);
        expect(await inbox(other.userId)).toMatchObject(expected);
        expect(await inbox(target.userId)).toEqual([]);
        await db.transaction((tx) =>
            mergeGuestIntoVerifiedUser({
                db: tx,
                guestUserId: source.userId,
                verifiedUserId: other.userId,
                now: new Date(),
            }),
        );
        expect(await inbox(other.userId)).toMatchObject(expected);
        await db
            .update(schema.conversationTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.conversationTable.id, target.conversation.id));
        expect(await inbox(other.userId)).toMatchObject([{ target: undefined }]);
    });

    it("searches beyond the first review page and continues past a withdrawn anchor", async () => {
        const author = await fixture("polis");
        const reviewer = await fixture("polis");
        const conversationSlugId = author.conversation.slugId;
        const polisConfigId = author.conversation.polisConfigId;
        if (polisConfigId === null)
            throw new Error("Missing Mapping configuration");
        await db.insert(schema.emailTable).values({
            userId: reviewer.userId,
            email: `${reviewer.userId}@example.org`,
            type: "primary",
        });
        await db.insert(schema.organizationMembershipTable).values({
            userId: reviewer.userId,
            organizationId: author.organizationId,
            role: "moderator",
        });
        const submissions = Array.from({ length: 31 }, (_, index) => ({
            conversationId: author.conversation.id,
            polisConfigId,
            authorId: author.userId,
            slugId: randomUUID().replaceAll("-", "").slice(0, 22),
            content:
                index === 0
                    ? "<p>10% <strong>móre</strong> trees</p>"
                    : "<p>100 more trees</p>",
        }));
        await db.insert(schema.opinionSubmissionTable).values([
            ...submissions,
            {
                ...first(submissions),
                slugId: randomUUID().replaceAll("-", "").slice(0, 22),
                content: "<p>Other suggestion</p>",
            },
        ]);
        const read = (parameters: {
            search?: string;
            cursor?: { kind: "pending"; slugId: string };
        }) =>
            readModerationFeed({
                ...reviewer.context,
                displayLanguage: "en",
                request: {
                    conversationSlugId,
                    filter: "pending",
                    ...parameters,
                },
            });
        const page = await read({ search: "more" });
        expect(page.counts?.pending).toBe(31);
        expect(page.submissions).toHaveLength(30);
        expect(first(page.submissions).submissionSlugId).toBe(
            submissions.at(-1)?.slugId,
        );
        const cursor = page.nextCursor;
        if (cursor?.kind !== "pending")
            throw new Error("Missing review cursor");
        const match = [{ submissionSlugId: first(submissions).slugId }];
        const searched = await read({ search: "10% MORE" });
        expect(searched.submissions).toMatchObject(match);
        expect(searched.counts).toEqual({
            all: 1,
            pending: 1,
            visible: 0,
            moderated: 0,
            reported: 0,
        });
        expect((await read({ search: "strong" })).submissions).toEqual([]);
        await changeContributionSubmission({
            ...author.context,
            request: {
                conversationSlugId,
                submissionSlugId: cursor.slugId,
                expectedRevision: 1,
                change: { action: "withdraw" },
            },
        });
        const next = await read({ cursor, search: "more" });
        expect(next.counts).toBeUndefined();
        expect((await read({})).counts?.pending).toBe(31);
        expect(next.submissions).toMatchObject(match);
        expect(next.nextCursor).toBeUndefined();
        const exact = { conversationSlugId, submissionSlugId: cursor.slugId };
        const receipt = await readContributionSubmissions({
            ...author.context,
            request: { ...exact, audience: "author" },
        });
        expect(receipt.submissions).toEqual([]);
        expect(receipt.resolution).toEqual({
            status: "withdrawn",
            revision: 1,
        });
        for (const audience of ["author", "facilitator"] as const) {
            const other = await readContributionSubmissions({
                ...reviewer.context,
                request: { ...exact, audience },
            });
            expect(other.submissions).toEqual([]);
            expect(other.resolution).toBeUndefined();
        }
    });

    it.each(["polis", "bws", "pairwise"] as const)(
        "keeps both authors' pending %s statements when a guest signs in",
        async (family) => {
            const guest = await fixture(family);
            const destination = await fixture("polis");
            if (family !== "polis")
                await guest.edit({ expectedEnabled: false, enabled: true });
            const conversationSlugId = guest.conversation.slugId;
            await db
                .update(schema.conversationTable)
                .set({ preModerationEnabledOverride: true })
                .where(eq(schema.conversationTable.slugId, conversationSlugId));
            const ids = [];
            for (const author of [guest, destination]) {
                const submissionSlugId = randomUUID()
                    .replaceAll("-", "")
                    .slice(0, 22);
                ids.push(submissionSlugId);
                await saveContributionSubmission({
                    ...author.context,
                    voteBuffer: createVoteBufferMock(),
                    request: {
                        conversationSlugId,
                        submissionSlugId,
                        expectedRevision: 0,
                        body: {
                            kind:
                                family === "polis"
                                    ? "opinion"
                                    : "prioritizationItem",
                            content: `<p>Statement ${ids.length}</p>`,
                        },
                    },
                });
            }
            await db.transaction(async (tx) => {
                await mergeGuestIntoVerifiedUser({
                    db: tx,
                    guestUserId: guest.userId,
                    verifiedUserId: destination.userId,
                    now: new Date(),
                });
            });
            const { submissions } = await readContributionSubmissions({
                ...destination.context,
                request: { conversationSlugId, audience: "author" },
            });
            expect(submissions).toHaveLength(2);
            expect(
                submissions.map((row) => row.submissionSlugId).sort(),
            ).toEqual(ids.sort());
            expect(submissions.every((row) => row.status === "pending")).toBe(
                true,
            );
        },
    );

    it.each(["polis", "bws", "pairwise"] as const)(
        "shows only the rejected %s revision and reason in public moderation history",
        async (family) => {
            const f = await fixture(family);
            const reviewer = await fixture("polis");
            if (family !== "polis")
                await f.edit({ expectedEnabled: false, enabled: true });
            await db
                .update(schema.projectTable)
                .set({ preModerationEnabled: true })
                .where(eq(schema.projectTable.id, f.conversation.projectId));
            const conversationSlugId = f.conversation.slugId;
            const submissionSlugId = randomUUID()
                .replaceAll("-", "")
                .slice(0, 22);
            const detection = vi.spyOn(
                languageMetadata,
                "resolveContentLanguageMetadata",
            );
            const save = (expectedRevision: number) =>
                saveContributionSubmission({
                    ...f.context,
                    voteBuffer: createVoteBufferMock(),
                    request: {
                        conversationSlugId,
                        submissionSlugId,
                        expectedRevision,
                        body: {
                            kind:
                                family === "polis"
                                    ? "opinion"
                                    : "prioritizationItem",
                            content: `<p>Proposed revision ${String(expectedRevision + 1)}</p>`,
                        },
                    },
                });
            const review = () =>
                readContributionSubmissions({
                    ...reviewer.context,
                    request: { conversationSlugId, audience: "facilitator" },
                });
            const reject = (expectedRevision: number) =>
                changeContributionSubmission({
                    ...reviewer.context,
                    request: {
                        conversationSlugId,
                        submissionSlugId,
                        expectedRevision,
                        change: { action: "reject", reason: "Already proposed" },
                    },
                });
            const history = async () =>
                (await readParticipantFeedback({
                    db,
                    request: { conversationSlugId, view: "history" },
                    displayLanguage: "en",
                    userId: undefined,
                })).items;
            await save(0);
            expect(await history()).toEqual([]);
            expect(
                (
                    await readContributionSubmissions({
                        ...reviewer.context,
                        request: { conversationSlugId, audience: "author" },
                    })
                ).submissions,
            ).toEqual([]);
            await expect(review()).rejects.toMatchObject({ statusCode: 403 });
            await db.insert(schema.organizationMembershipTable).values({
                userId: reviewer.userId,
                organizationId: f.organizationId,
                role: "moderator",
            });
            expect((await review()).submissions).toMatchObject([
                { revision: 1, status: "pending" },
            ]);
            await save(1);
            await expect(reject(1)).rejects.toMatchObject({ statusCode: 409 });
            await reject(2);
            const withdrawn = randomUUID().replaceAll("-", "").slice(0, 22);
            await saveContributionSubmission({
                ...f.context,
                voteBuffer: createVoteBufferMock(),
                request: {
                    conversationSlugId,
                    submissionSlugId: withdrawn,
                    expectedRevision: 0,
                    body: {
                        kind:
                            family === "polis"
                                ? "opinion"
                                : "prioritizationItem",
                        content: "<p>Withdraw me</p>",
                    },
                },
            });
            await changeContributionSubmission({
                ...f.context,
                request: {
                    conversationSlugId,
                    submissionSlugId: withdrawn,
                    expectedRevision: 1,
                    change: { action: "withdraw" },
                },
            });
            const own = await readContributionSubmissions({
                ...f.context,
                request: { conversationSlugId, audience: "author" },
            });
            expect(own.submissions).toMatchObject([
                { status: "rejected", revision: 2 },
            ]);
            expect(await review()).toEqual(own);
            expect(await history()).toMatchObject([
                {
                    kind: "submission",
                    receipt: {
                        status: "rejected",
                        rejectionReason: "Already proposed",
                        body: { content: "<p>Proposed revision 2</p>" },
                    },
                },
            ]);
            expect(detection).not.toHaveBeenCalled();
            await deleteUserAccount({ db, userId: f.userId });
            expect((await review()).submissions).toEqual([]);
            expect(await history()).toEqual([]);
        },
    );

    it.each(["polis", "bws", "pairwise"] as const)(
        "approves %s once after approval is switched off",
        async (family) => {
            const f = await fixture(family);
            const reviewer = await fixture("polis");
            if (family !== "polis")
                await f.edit({ expectedEnabled: false, enabled: true });
            await db.insert(schema.organizationMembershipTable).values({
                userId: reviewer.userId,
                organizationId: f.organizationId,
                role: "moderator",
            });
            const conversationSlugId = f.conversation.slugId;
            const submissionSlugId = randomUUID()
                .replaceAll("-", "")
                .slice(0, 22);
            const policy = (enabled: boolean) =>
                db
                    .update(schema.conversationTable)
                    .set({ preModerationEnabledOverride: enabled })
                    .where(eq(schema.conversationTable.id, f.conversation.id));
            await policy(true);
            const voteBuffer = createVoteBufferMock();
            await saveContributionSubmission({
                ...f.context,
                voteBuffer,
                request: {
                    conversationSlugId,
                    submissionSlugId,
                    expectedRevision: 0,
                    body: {
                        kind:
                            family === "polis"
                                ? "opinion"
                                : "prioritizationItem",
                        content: "<p>Build a bridge</p>",
                    },
                },
            });
            await policy(false);
            const approve = () =>
                approveContributionSubmission({
                    ...reviewer.context,
                    voteBuffer,
                    valkey: undefined,
                    request: {
                        conversationSlugId,
                        submissionSlugId,
                        expectedRevision: 1,
                    },
                });
            // Reproduce an author edit holding its identity lock while the
            // reviewer has already reached the activity.
            await db.transaction(async (tx) => {
                await tx
                    .select({ id: schema.userTable.id })
                    .from(schema.userTable)
                    .where(eq(schema.userTable.id, f.userId))
                    .for("share");
                await expect(approve()).rejects.toMatchObject({
                    statusCode: 409,
                });
            });
            const attempts = await Promise.allSettled([approve(), approve()]);
            expect(attempts.map((result) => result.status).sort()).toEqual([
                "fulfilled",
                "rejected",
            ]);
            const notices = async () =>
                (await getInbox({ db, userId: f.userId, lastSlugId: undefined }))
                    .notificationList.filter((row) => row.type === "contribution_decision");
            const approved = await notices();
            expect(approved).toMatchObject([
                { target: { decision: "approved", conversationSlugId } },
            ]);
            const notificationSlugId = first(approved).slugId;
            const open = (userId: string) =>
                readNotificationDecision({
                    db,
                    userId,
                    request: { conversationSlugId, notificationSlugId },
                });
            await expect(open(reviewer.userId)).rejects.toMatchObject({ statusCode: 404 });
            expect((await open(f.userId)).decision).toBe("approved");
            const table =
                family === "polis"
                    ? schema.opinionTable
                    : schema.rankingItemTable;
            const live = await db
                .select({ authorId: table.authorId })
                .from(table)
                .where(eq(table.conversationId, f.conversation.id));
            expect(live).toEqual([{ authorId: f.userId }]);
            if (family === "polis") {
                const current = async () =>
                    first(
                        await db
                            .select({
                                sourceVersion:
                                    schema.opinionContentTable.publicId,
                                content: schema.opinionContentTable.content,
                            })
                            .from(schema.opinionTable)
                            .innerJoin(
                                schema.opinionContentTable,
                                eq(
                                    schema.opinionTable.currentContentId,
                                    schema.opinionContentTable.id,
                                ),
                            )
                            .where(
                                eq(
                                    schema.opinionTable.conversationId,
                                    f.conversation.id,
                                ),
                            ),
                    );
                const before = await current();
                await policy(true);
                const replacement = {
                    conversationSlugId,
                    submissionSlugId: randomUUID()
                        .replaceAll("-", "")
                        .slice(0, 22),
                };
                await saveContributionSubmission({
                    ...f.context,
                    voteBuffer,
                    request: {
                        ...replacement,
                        expectedRevision: 0,
                        body: {
                            kind: "opinion",
                            content: "<p>Build a cycling bridge</p>",
                            sourceVersion: before.sourceVersion,
                        },
                    },
                });
                expect(await current()).toEqual(before);
                await approveContributionSubmission({
                    ...reviewer.context,
                    voteBuffer,
                    valkey: undefined,
                    request: { ...replacement, expectedRevision: 1 },
                });
                expect((await current()).content).toContain("cycling bridge");
                // A previous approval must not appear to endorse new wording.
                await expect(open(f.userId)).rejects.toMatchObject({ statusCode: 404 });
                expect(await notices()).toContainEqual(
                    expect.objectContaining({ slugId: notificationSlugId, target: undefined }),
                );
            }
            expect(voteBuffer.add).toHaveBeenCalledTimes(
                family === "polis" ? 1 : 0,
            );
        },
    );

    it("keeps prospective restrictions independent of bulk moves and lifting", async () => {
        const f = await fixture("bws");
        await f.edit({ expectedEnabled: false, enabled: true });
        const moderator = await fixture("polis");
        const viewer = { db, userId: moderator.userId };
        const published = await f.submit();
        if (!published.success) throw new Error("Missing statement");
        const conversationSlugId = f.conversation.slugId;
        const target = {
            conversationSlugId,
            contributionSlugId: published.itemSlugId,
            scope: "project" as const,
        };
        const preview = () => previewModeration({ ...viewer, target });
        await expect(preview()).rejects.toMatchObject({ statusCode: 404 });
        await db.insert(schema.organizationMembershipTable).values({
            userId: moderator.userId,
            organizationId: f.organizationId,
            role: "moderator",
        });
        const initial = await preview();
        expect(initial.contributions).toMatchObject([
            { text: "Improve public transit" },
        ]);
        const decisionSlugId = randomUUID();
        const request = {
            ...target,
            decisionSlugId,
            revision: initial.revision,
            moveAll: false,
            restriction: "contributions" as const,
            reason: "spam" as const,
            explanation: "Duplicate",
        };
        const apply = { ...viewer, valkey: undefined, request };
        await applyModeration(apply);
        expect(
            await moderationOutcome({
                ...viewer,
                conversationSlugId,
                decisionSlugId,
            }),
        ).toEqual({ confirmed: true });
        await expect(f.submit()).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            resolveConversationParticipation({
                db,
                conversationSlugId,
                action: "contribution",
                deviceStatus: {
                    isKnown: true,
                    isRegistered: true,
                    isLoggedIn: false,
                    userId: f.userId,
                    credentials: { email: null, phone: null, rarimo: null },
                },
            }),
        ).resolves.toMatchObject({ success: false, reason: "account_required" });
        await db
            .update(schema.projectTable)
            .set({ preModerationEnabled: true })
            .where(eq(schema.projectTable.id, f.conversation.projectId));
        const policy = (readerId?: string) =>
            conversationParticipationPolicy({
                tx: db,
                conversationId: f.conversation.id,
                readerId,
            });
        expect(await policy(f.userId)).toEqual({
            approvalRequired: true,
            participationRestriction: "contributions",
        });
        expect((await policy()).participationRestriction).toBeUndefined();
        expect(
            (await policy(moderator.userId)).participationRestriction,
        ).toBeUndefined();
        await expect(
            saveContributionSubmission({
                ...f.context,
                voteBuffer: createVoteBufferMock(),
                request: {
                    conversationSlugId,
                    submissionSlugId: randomUUID()
                        .replaceAll("-", "")
                        .slice(0, 22),
                    expectedRevision: 0,
                    body: {
                        kind: "prioritizationItem",
                        content: "<p>Another suggestion</p>",
                    },
                },
            }),
        ).rejects.toMatchObject({
            statusCode: 403,
            restriction: "contributions",
        });
        const queue = await readContributionSubmissions({
            ...moderator.context,
            request: { conversationSlugId, audience: "facilitator" },
        });
        expect(queue.submissions).toEqual([]);
        const history = async () =>
            await readParticipantFeedback({
                db,
                request: { conversationSlugId, view: "history" },
                displayLanguage: "en",
                userId: undefined,
            });
        expect((await history()).items).toEqual([]);
        expect(
            await checkConversationParticipation({
                ...f.context,
                action: "vote",
            }),
        ).toMatchObject({ success: true });
        const after = await preview();
        expect(after.contributions).toEqual(initial.contributions);
        await expect(
            applyModeration({
                ...apply,
                request: {
                    ...request,
                    decisionSlugId: randomUUID(),
                    moveAll: true,
                    restriction: "none",
                },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        await applyModeration({
            ...apply,
            request: {
                ...request,
                decisionSlugId: randomUUID(),
                revision: after.revision,
                moveAll: true,
                restriction: "none",
            },
        });
        expect(
            (await listRestrictions({ ...viewer, conversationSlugId }))
                .restrictions,
        ).toMatchObject([
            {
                restrictionSlugId: decisionSlugId,
                scope: "project",
                restriction: "contributions",
            },
        ]);
        const moved = (await history()).items;
        expect(moved).toMatchObject([
            { kind: "prioritizationItem", itemSlugId: published.itemSlugId },
        ]);
        await liftRestriction({
            ...viewer,
            request: {
                conversationSlugId,
                restrictionSlugId: decisionSlugId,
                decisionSlugId: randomUUID(),
            },
        });
        expect((await preview()).contributions).toEqual([]);
        expect((await history()).items).toEqual(moved);
        expect(
            (await policy(f.userId)).participationRestriction,
        ).toBeUndefined();
        await db
            .update(schema.projectTable)
            .set({ preModerationEnabled: false })
            .where(eq(schema.projectTable.id, f.conversation.projectId));
        expect(
            (await getInbox({ db, userId: f.userId, lastSlugId: undefined }))
                .notificationList,
        ).toMatchObject([
            { type: "participant_moderation", restriction: "lifted" },
            { type: "contribution_decision" },
            { type: "participant_moderation", restriction: "contributions" },
        ]);
        expect((await f.submit()).success).toBe(true);
    });

    it("rejects a lift when the moderator loses access while waiting for the participant", async () => {
        const f = await fixture("pairwise");
        const { userId } = await fixture("polis");
        const [membership] = await db
            .insert(schema.organizationMembershipTable)
            .values({ organizationId: f.organizationId, userId, role: "moderator" })
            .returning({ id: schema.organizationMembershipTable.id });
        const restrictionSlugId = randomUUID();
        await db.insert(schema.participantModerationTable).values({
            decisionSlugId: restrictionSlugId,
            userId: f.userId,
            moderatorId: userId,
            projectId: f.conversation.projectId,
            conversationId: f.conversation.id,
            projectWide: false,
            movedCount: 0,
            restriction: "all",
            reason: "spam",
            explanation: "",
        });
        const { lift } = await db.transaction(async (tx) => {
            await tx
                .select({ id: schema.userTable.id })
                .from(schema.userTable)
                .where(eq(schema.userTable.id, f.userId))
                .for("no key update");
            const lift = liftRestriction({
                db,
                userId,
                request: {
                    conversationSlugId: f.conversation.slugId,
                    restrictionSlugId,
                    decisionSlugId: randomUUID(),
                },
            });
            await waitForBlockedQueries({ db, databaseName });
            await tx
                .update(schema.organizationMembershipTable)
                .set({ deletedAt: new Date() })
                .where(eq(schema.organizationMembershipTable.id, membership.id));
            return { lift };
        });
        await expect(lift).rejects.toMatchObject({ statusCode: 404 });
        expect(
            await conversationParticipationPolicy({
                tx: db,
                conversationId: f.conversation.id,
                readerId: f.userId,
            }),
        ).toMatchObject({ participationRestriction: "all" });
    });

    it("carries a project exclusion into future QV activities and through guest sign-in", async () => {
        const f = await fixture("polis");
        await seedOpinionGroupSpecs({ db, keys: ["moderation"] });
        await createConversationViewSnapshotsFromCurrentState({
            db,
            conversationId: f.conversation.id,
            viewReason: "conversation_content_updated",
        });
        const moderator = await fixture("polis");
        const viewer = { db, userId: moderator.userId };
        await db.insert(schema.organizationMembershipTable).values({
            userId: moderator.userId,
            organizationId: f.organizationId,
            role: "moderator",
        });
        const voteBuffer = createVoteBufferMock();
        for (const body of ["First", "Second"]) {
            await postNewOpinion({
                ...f.context,
                isSeed: false,
                commentBody: `<p>${body} proposal</p>`,
                useGoogleLanguageDetection: false,
                voteBuffer,
            });
        }
        const statement = first(
            await db
                .select()
                .from(schema.opinionTable)
                .where(
                    eq(schema.opinionTable.conversationId, f.conversation.id),
                ),
        );
        const target = {
            conversationSlugId: f.conversation.slugId,
            contributionSlugId: statement.slugId,
            scope: "project" as const,
        };
        const { revision, contributions } = await previewModeration({
            ...viewer,
            target,
        });
        expect(contributions).toHaveLength(2);
        await applyModeration({
            ...viewer,
            valkey: undefined,
            request: {
                ...target,
                revision,
                decisionSlugId: randomUUID(),
                moveAll: true,
                restriction: "all",
                reason: "spam",
                explanation: "",
            },
        });
        expect(
            (await previewModeration({ ...viewer, target })).contributions,
        ).toHaveLength(0);
        const history = await readParticipantFeedback({
            db,
            request: {
                conversationSlugId: target.conversationSlugId,
                view: "history",
            },
            displayLanguage: "en",
            userId: undefined,
        });
        expect(history.items).toMatchObject([
            { kind: "opinion" },
            { kind: "opinion" },
        ]);
        const qv = await fixture("qv");
        const check = (action: "vote" | "survey" | "withdraw") =>
            checkConversationParticipation({
                ...qv.context,
                action,
                didWrite: f.context.didWrite,
            });
        expect((await check("vote")).success).toBe(true);
        await db
            .update(schema.conversationTable)
            .set({ projectId: f.conversation.projectId })
            .where(eq(schema.conversationTable.id, qv.conversation.id));
        await expect(check("vote")).rejects.toMatchObject({
            statusCode: 403,
            restriction: "all",
        });
        await expect(check("survey")).rejects.toMatchObject({
            statusCode: 403,
        });
        expect((await check("withdraw")).success).toBe(true);
        await db.transaction((tx) =>
            mergeGuestIntoVerifiedUser({
                db: tx,
                guestUserId: f.userId,
                verifiedUserId: qv.userId,
                now: new Date(),
                didWrite: f.context.didWrite,
            }),
        );
        await expect(
            checkConversationParticipation({ ...qv.context, action: "vote" }),
        ).rejects.toMatchObject({ statusCode: 403 });
        expect(
            (
                await listRestrictions({
                    ...viewer,
                    conversationSlugId: qv.conversation.slugId,
                })
            ).restrictions,
        ).toMatchObject([{ scope: "project", restriction: "all" }]);
    });

    async function publishedSeed(preModerationEnabledOverride = true) {
        const f = await fixture("polis");
        await db.insert(schema.organizationMembershipTable).values({
            userId: f.userId,
            organizationId: f.organizationId,
            role: "admin",
        });
        await db
            .update(schema.conversationTable)
            .set({ preModerationEnabledOverride })
            .where(eq(schema.conversationTable.id, f.conversation.id));
        const seed = await postNewOpinion({
            db,
            conversationSlugId: f.conversation.slugId,
            now: new Date(),
            isSeed: true,
            normalizedContent: {
                html: "<p>Improve public transit</p>",
                plainText: "Improve public transit",
            },
            conversationMetadata: {
                conversationId: f.conversation.id,
                conversationContentId: f.conversationContentId,
                conversationAuthorId: f.userId,
            },
        });
        return { f, seed };
    }

    it("keeps one active conversation lock across concurrent decisions and rejects a restricted moderator", async () => {
        const { userId, conversation } = await fixture("polis");
        const target = { db, postSlugId: conversation.slugId };
        const lock = () => moderateByPostSlugId({
            ...target,
            userId,
            moderationAction: "lock",
            moderationReason: "spam",
            moderationExplanation: "Repeated spam",
        });
        await db.update(schema.userTable)
            .set({ isSiteModerator: true })
            .where(eq(schema.userTable.id, userId));
        await Promise.all([lock(), lock()]);
        expect((await fetchModerationReportByPostSlugId(target)).status).toBe("moderated");
        await withdrawModerationReportByPostSlugId(target);
        expect((await fetchModerationReportByPostSlugId(target)).status).toBe("unmoderated");
        await lock();
        await db.update(schema.userTable)
            .set({ authRestrictedAt: new Date(), authRestrictionReason: "test restriction" })
            .where(eq(schema.userTable.id, userId));
        await expect(lock()).rejects.toMatchObject({ statusCode: 403 });
    });

    it("leaves hidden and newly arrived alerts unread after a legacy read", async () => {
        const visible = await publishedSeed();
        const hidden = await publishedSeed();
        const { userId } = await fixture("polis");
        const alerts = { db, userId, lastSlugId: undefined };
        async function notify({ f, seed }: typeof visible) {
            const opinion = first(
                await db
                    .select({ id: schema.opinionTable.id })
                    .from(schema.opinionTable)
                    .where(eq(schema.opinionTable.slugId, seed.opinionSlugId)),
            );
            const notice = first(
                await db
                    .insert(schema.notificationTable)
                    .values({
                        userId,
                        slugId: randomUUID().slice(0, 8),
                        notificationType: "new_opinion",
                    })
                    .returning({ id: schema.notificationTable.id }),
            );
            await db.insert(schema.notificationNewOpinionTable).values({
                notificationId: notice.id,
                conversationId: f.conversation.id,
                opinionId: opinion.id,
                authorId: f.userId,
            });
            return opinion.id;
        }
        await notify(visible);
        const opinionId = await notify(hidden);
        const returned = (await getNotifications(alerts)).notificationList;
        expect(returned).toHaveLength(2);
        const notificationSlugIds = returned.map((item) => item.slugId);
        await markNotificationsAsRead({
            db,
            userId: visible.f.userId,
            scope: "legacy",
            notificationSlugIds,
        });
        await db.insert(schema.opinionModerationTable).values({
            opinionId,
            moderationAction: "hide",
            moderationReason: "off_topic",
        });
        expect((await getNotifications(alerts)).notificationList).toMatchObject([
            { routeTarget: { opinionSlugId: visible.seed.opinionSlugId }, isRead: false },
        ]);
        await notify(await publishedSeed());
        await markNotificationsAsRead({
            db,
            userId,
            scope: "legacy",
            notificationSlugIds,
        });
        expect((await getNotifications(alerts)).notificationList).toMatchObject([
            { isRead: false },
            { isRead: true },
        ]);
        const [missed, unavailable, older] = (await getInbox(alerts))
            .notificationList;
        expect(missed).toMatchObject({ isRead: false });
        expect(unavailable).toEqual({
            type: "opinion_unavailable",
            slugId: expect.any(String),
            createdAt: expect.any(String),
            isRead: false,
        });
        expect(older).toMatchObject({
            routeTarget: { opinionSlugId: visible.seed.opinionSlugId },
            isRead: true,
        });
        await markNotificationsAsRead({ db, userId, scope: "inbox" });
        expect(
            (await getInbox(alerts)).notificationList.every(
                (item) => item.isRead,
            ),
        ).toBe(true);
    });

    it("keeps facilitator misconduct reports out of facilitator review", async () => {
        const { f, seed } = await publishedSeed();
        const { userId } = await fixture("polis");
        const conversationSlugId = f.conversation.slugId;
        const report = {
            db,
            userId,
            presentation: {
                displayLanguage: "en",
                baseImageServiceUrl: "",
                mediaOrigin: "",
            },
        } as const;
        const request = {
            reason: "facilitator_misconduct",
            explanation: "Concern about a moderation decision",
            reportSlugId: randomUUID(),
        } as const;
        await expect(
            submitReport({
                ...report,
                request: {
                    ...request,
                    target: {
                        kind: "opinion",
                        conversationSlugId,
                        opinionSlugId: seed.opinionSlugId,
                        sourceVersion:
                            seed.displayedOpinionItem.displayContent
                                .sourceVersion,
                    },
                },
            }),
        ).rejects.toMatchObject({ statusCode: 400 });
        const receipt = await submitReport({
            ...report,
            request: {
                ...request,
                target: { kind: "conversation", conversationSlugId },
            },
        });
        expect(receipt.siteStatus).toBe("received");
        expect(receipt.facilitatorStatus).toBeUndefined();
    });

    it("keeps the reporter private and leaves later reports and Agora review open after dismissal", async () => {
        const { f, seed } = await publishedSeed();
        const { userId } = await fixture("polis");
        const reviewer = {
            db,
            userId: f.userId,
            target: {
                conversationSlugId: f.conversation.slugId,
                contributionSlugId: seed.opinionSlugId,
            },
        };
        const report = async (explanation: string) =>
            await submitReport({
                db,
                userId,
                presentation: {
                    displayLanguage: "en",
                    baseImageServiceUrl: "",
                    mediaOrigin: "",
                },
                request: {
                    target: {
                        kind: "opinion",
                        conversationSlugId: f.conversation.slugId,
                        opinionSlugId: seed.opinionSlugId,
                        sourceVersion:
                            seed.displayedOpinionItem.displayContent
                                .sourceVersion,
                    },
                    reportSlugId: randomUUID(),
                    reason: "spam",
                    explanation,
                },
            });
        const receipt = await report("Unrelated promotion");
        const { reports } = await readReviews(reviewer);
        const { reviewSlugId } = first(reports);
        expect(reports).toEqual([
            {
                reviewSlugId,
                status: "open",
                reason: "spam",
                explanation: "Unrelated promotion",
                sourceVersion:
                    seed.displayedOpinionItem.displayContent.sourceVersion,
            },
        ]);
        expect(reviewSlugId).not.toBe(receipt.reportSlugId);
        await report("Also links to an advert");
        await reviewDecision({
            ...reviewer,
            target: {
                ...reviewer.target,
                decisionSlugId: randomUUID(),
                reviewSlugIds: [reviewSlugId],
            },
        });
        expect(
            (await readReviews(reviewer)).reports.filter(
                (r) => r.status === "open",
            ),
        ).toMatchObject([{ explanation: "Also links to an advert" }]);
        const slugId = receipt.reportSlugId;
        expect(await readReportOutcome({ db, userId, slugId })).toMatchObject({
            receipt: { facilitatorStatus: "dismissed", siteStatus: "received" },
        });
        expect(
            await readReportOutcome({ db, userId: f.userId, slugId }),
        ).toEqual({ status: "unconfirmed" });
    });

    it("publishes an organizer seed immediately but rejects facilitator Move", async () => {
        const { f, seed } = await publishedSeed();
        expect(seed.opinionItem.isSeed).toBe(true);
        await expect(
            changeManagedMappingOpinion({
                db,
                userId: f.userId,
                request: {
                    conversationSlugId: f.conversation.slugId,
                    opinionSlugId: seed.opinionSlugId,
                    action: "move",
                    reason: "off_topic",
                    explanation: "Outside the scope of this activity",
                },
            }),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: "Seed statements cannot be moved",
        });
    });

    it.each(["polis", "bws", "pairwise"] as const)(
        "blocks legacy %s publication when approval is inherited and respects an explicit Off",
        async (family) => {
            const f = await fixture(family);
            if (family !== "polis") {
                expect(
                    await f.edit({ expectedEnabled: false, enabled: true }),
                ).toMatchObject({ success: true });
            }
            const voteBuffer = createVoteBufferMock();
            const submit =
                family === "polis"
                    ? () =>
                          postNewOpinion({
                              ...f.context,
                              commentBody: "<p>Improve public transit</p>",
                              isSeed: false,
                              voteBuffer,
                          })
                    : f.submit;
            await db
                .update(schema.projectTable)
                .set({ preModerationEnabled: true })
                .where(eq(schema.projectTable.id, f.conversation.projectId));

            const detection = vi.spyOn(
                languageMetadata,
                "resolveContentLanguageMetadata",
            );
            await expect(submit()).rejects.toMatchObject({ statusCode: 409 });
            expect(detection).not.toHaveBeenCalled();
            const opinions = await db
                .select({ id: schema.opinionTable.id })
                .from(schema.opinionTable)
                .where(
                    eq(schema.opinionTable.conversationId, f.conversation.id),
                );
            const items = await db
                .select({ id: schema.rankingItemTable.id })
                .from(schema.rankingItemTable)
                .where(
                    eq(
                        schema.rankingItemTable.conversationId,
                        f.conversation.id,
                    ),
                );
            expect(opinions).toHaveLength(0);
            expect(items).toHaveLength(0);
            expect(voteBuffer.add).not.toHaveBeenCalled();

            await db
                .update(schema.conversationTable)
                .set({ preModerationEnabledOverride: false })
                .where(eq(schema.conversationTable.id, f.conversation.id));
            expect(await submit()).toMatchObject({ success: true });
        },
    );

    it("keeps Gathering-derived comparisons vote-only even after the source is gone", async () => {
        const target = await fixture("bws");
        await db.insert(schema.conversationLinkTable).values({
            targetConversationId: target.conversation.id,
            sourceTypeAtPublish: "gathering",
            sourceTitleAtPublish: "Gathering",
        });
        expect(
            await target.edit({ expectedEnabled: false, enabled: true }),
        ).toMatchObject({
            success: false,
            reason: "participant_statements_unsupported",
        });
        expect(await target.submit()).toMatchObject({
            success: false,
            reason: "participant_statements_unsupported",
        });
    });

    it("attributes only published comparison items, keeping guest and seed accounts private", async () => {
        const f = await fixture("pairwise");
        const member = await fixture("polis");
        await db
            .update(schema.userTable)
            .set({ username: "guest_pseudonym" })
            .where(eq(schema.userTable.id, f.userId));
        await db
            .update(schema.userTable)
            .set({ username: "public_member" })
            .where(eq(schema.userTable.id, member.userId));
        await db.insert(schema.emailTable).values({
            userId: member.userId,
            email: "public_member@example.org",
            type: "primary",
            createdAt: new Date("2025-01-01T00:00:00Z"),
        });
        const projectId = f.conversation.projectId;
        await db.insert(schema.organizationHandleTable).values({
            handle: "statement-tests",
            organizationId: f.organizationId,
            isCurrent: true,
        });
        await db.insert(schema.projectPublicSlugTable).values({
            projectId,
            slug: "statement-tests",
            isCurrent: true,
        });
        await db.insert(schema.projectOrganizationAttributionTable).values({
            projectId,
            organizationId: f.organizationId,
            role: "project_owner",
        });
        const createdAt = new Date("2025-01-02T03:04:05Z");
        for (const [position, authorId] of [
            member.userId,
            f.userId,
            member.userId,
        ].entries()) {
            const item = first(
                await db
                    .insert(schema.rankingItemTable)
                    .values({
                        conversationId: f.conversation.id,
                        slugId: randomUUID().slice(0, 8),
                        isSeed: position === 0,
                        authorId,
                        position,
                        createdAt,
                    })
                    .returning(),
            );
            const version = first(
                await db
                    .insert(schema.rankingItemContentTable)
                    .values({
                        rankingItemId: item.id,
                        conversationContentId: f.conversationContentId,
                        title: "Current text",
                        content: "Current text",
                        contentPlainText: "Current text",
                    })
                    .returning(),
            );
            await db
                .update(schema.rankingItemTable)
                .set({ currentContentId: version.id })
                .where(eq(schema.rankingItemTable.id, item.id));
        }
        async function read(userId?: string) {
            const ballot = await readComparisonBallot({
                db,
                userId,
                request: { conversationSlugId: f.conversation.slugId },
                displayPreferences: {
                    displayLanguage: "en",
                    targetLanguage: "en",
                    spokenLanguages: ["en"],
                    translationAllowed: false,
                },
                baseImageServiceUrl: "https://images.example.com",
                mediaOrigin: "https://api.example.com",
            });
            return Dto.comparisonBallot.parse(ballot).items;
        }
        const time = createdAt.toISOString();
        expect((await read()).map((item) => item.identity)).toEqual([
            {
                kind: "seed",
                createdAt: time,
                credit: { displayName: "Statement tests" },
            },
            {
                kind: "submitted",
                createdAt: time,
                participant: { label: "anonymous" },
            },
            {
                kind: "submitted",
                createdAt: time,
                participant: { username: "public_member" },
            },
        ]);
        expect((await read(f.userId))[1]).toMatchObject({
            mine: true,
            identity: { participant: { label: "you" } },
        });
        expect((await read(member.userId)).map((item) => item.mine)).toEqual([
            false,
            false,
            true,
        ]);
        await db.insert(schema.emailTable).values({
            userId: f.userId,
            email: "later_signup@example.org",
            type: "primary",
            createdAt: new Date("2025-02-01T00:00:00Z"),
        });
        await db
            .update(schema.projectTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(schema.projectTable.id, projectId));
        await db
            .update(schema.userTable)
            .set({ isDeleted: true })
            .where(eq(schema.userTable.id, member.userId));
        expect((await read()).map((item) => item.identity)).toEqual([
            { kind: "seed", createdAt: time },
            {
                kind: "submitted",
                createdAt: time,
                participant: { label: "anonymous" },
            },
        ]);
    });

    it("lets a guest remove only their reviewed statement after submissions stop", async () => {
        const f = await fixture("pairwise");
        const other = await fixture("polis");
        await f.edit({ expectedEnabled: false, enabled: true });
        expect(await f.submit()).toMatchObject({ success: true });
        expect(await f.submit({
            statementBody: "<p>Add bike lanes</p>",
            author: other.context.didWrite,
        })).toMatchObject({ success: true });
        await f.edit({ expectedEnabled: true, enabled: false });
        await db
            .update(schema.conversationTable)
            .set({ isClosed: true })
            .where(eq(schema.conversationTable.id, f.conversation.id));

        const conversationSlugId = f.conversation.slugId;
        const mine = () =>
            readParticipantFeedback({
                db,
                userId: f.userId,
                displayLanguage: "en",
                request: { conversationSlugId, view: "mine" },
            });
        const [item] = (await mine()).items;
        if (item?.kind !== "prioritizationItem" || !item.canDelete)
            throw new Error("Missing participant deletion action");
        const request = {
            conversationSlugId,
            expectedViewerId: f.userId,
            target: { kind: item.kind, itemSlugId: item.itemSlugId },
            sourceVersion: item.sourceVersion,
        };
        const command = {
            db,
            didWrite: f.context.didWrite,
            request,
            checkOnly: false,
            valkey: undefined,
        };
        await expect(
            participantStatementRemoval({
                ...command,
                didWrite: other.context.didWrite,
                request: { ...request, expectedViewerId: other.userId },
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        const stale = { ...request, sourceVersion: randomUUID() };
        await expect(
            participantStatementRemoval({ ...command, request: stale }),
        ).rejects.toMatchObject({ statusCode: 409 });
        await participantStatementRemoval(command);
        expect((await mine()).items).toEqual([]);
        const check = { ...command, checkOnly: true };
        await expect(participantStatementRemoval(check)).resolves.toEqual({
            deleted: true,
        });
        await expect(
            participantStatementRemoval({ ...check, request: stale }),
        ).resolves.toEqual({ deleted: false });
    });

    it.each(["bws", "pairwise"] as const)(
        "rejects OFF then creates a participant-authored %s item when enabled",
        async (family) => {
            const f = await fixture(family);
            expect(await f.submit()).toEqual({
                success: false,
                reason: "participant_statements_disabled",
            });
            expect(
                await f.edit({ expectedEnabled: false, enabled: true }),
            ).toMatchObject({
                success: true,
                participantStatements: { supported: true, enabled: true },
            });
            const result = await f.submit();
            expect(result.success).toBe(true);
            if (result.success) {
                expect(result.loginStatus).toMatchObject({
                    isKnown: true,
                    isRegistered: false,
                    userId: f.userId,
                });
                expect(result.loginStatus).not.toHaveProperty("sessionExpiry");
            }
            const items = await db
                .select()
                .from(schema.rankingItemTable)
                .where(
                    eq(
                        schema.rankingItemTable.conversationId,
                        f.conversation.id,
                    ),
                );
            expect(items).toHaveLength(1);
            expect(first(items)).toMatchObject({
                authorId: f.userId,
                isSeed: false,
                lifecycleStatus: "active",
            });
            expect(
                await db
                    .select()
                    .from(schema.comparisonResponseTable)
                    .where(
                        eq(
                            schema.comparisonResponseTable.conversationId,
                            f.conversation.id,
                        ),
                    ),
            ).toHaveLength(0);
            const config = first(
                await db
                    .select()
                    .from(schema.rankingConversationConfigTable)
                    .where(
                        eq(
                            schema.rankingConversationConfigTable.id,
                            f.comparisonConfig?.id ?? -1,
                        ),
                    ),
            );
            expect(config).toMatchObject({
                itemCount: 1,
                totalItemCount: 1,
                participantCount: 0,
                voteCount: 0,
            });
            expect(
                await db
                    .select()
                    .from(schema.realtimeEventOutboxTable)
                    .where(
                        eq(
                            schema.realtimeEventOutboxTable.eventType,
                            "comparison_items_updated",
                        ),
                    ),
            ).not.toHaveLength(0);
            await expect(f.edit({ expectedEnabled: true, enabled: false }))
                .rejects.toMatchObject({ statusCode: 422 });
            expect(await f.submit({ statementBody: "<p>Add bike lanes</p>" })).toMatchObject({ success: true });
            expect(await f.edit({ expectedEnabled: true, enabled: false }))
                .toMatchObject({ success: true });
            expect(await f.submit()).toEqual({
                success: false,
                reason: "participant_statements_disabled",
            });
            expect(
                await db
                    .select()
                    .from(schema.rankingItemTable)
                    .where(
                        eq(
                            schema.rankingItemTable.conversationId,
                            f.conversation.id,
                        ),
                    ),
            ).toHaveLength(2);
        },
    );

    it("rejects QV updates and both cross-family submission paths", async () => {
        const f = await fixture("qv");
        expect(
            await f.edit({ expectedEnabled: false, enabled: true }),
        ).toMatchObject({
            success: false,
            reason: "participant_statements_unsupported",
        });
        expect(
            await f.edit({ expectedEnabled: false, enabled: false }),
        ).toMatchObject({
            success: false,
            reason: "participant_statements_unsupported",
        });
        const persist = vi.fn(async () => undefined);
        for (const family of ["polis", "comparisons"] as const)
            expect(
                await withParticipantStatementAdmission({
                    ...f.context,
                    family,
                    persist,
                }),
            ).toEqual({
                success: false,
                reason: "participant_statements_unsupported",
            });
        expect(persist).not.toHaveBeenCalled();
        await expect(
            db
                .update(schema.conversationTable)
                .set({
                    polisConfigId: first(
                        await db
                            .insert(schema.polisConversationConfigTable)
                            .values({})
                            .returning(),
                    ).id,
                })
                .where(eq(schema.conversationTable.id, f.conversation.id)),
        ).rejects.toThrow();
    });

    it("detects stale intentional edits without changing content or scoring inputs", async () => {
        const f = await fixture("pairwise");
        expect(
            await f.edit({ expectedEnabled: false, enabled: true }),
        ).toMatchObject({ success: true });
        expect(
            await f.edit({ expectedEnabled: false, enabled: false }),
        ).toMatchObject({
            success: false,
            reason: "participant_statements_changed",
        });
        expect(await f.edit(undefined)).toMatchObject({
            success: true,
            participantStatements: { supported: true, enabled: true },
        });
        const row = first(
            await db
                .select()
                .from(schema.conversationTable)
                .where(eq(schema.conversationTable.id, f.conversation.id)),
        );
        expect(row.isEdited).toBe(false);
        const config = first(
            await db
                .select()
                .from(schema.rankingConversationConfigTable)
                .where(
                    eq(
                        schema.rankingConversationConfigTable.id,
                        f.comparisonConfig?.id ?? -1,
                    ),
                ),
        );
        expect(config.scoringInputRevision).toBe(0);
    });

    it("lets an admitted write finish before disabling and rejects later writes", async () => {
        const { f } = await publishedSeed(false);
        const entered = barrier();
        const release = barrier();
        const submission = withParticipantStatementAdmission({
            ...f.context,
            persist: async () => {
                entered.resolve();
                await release.promise;
                return "accepted";
            },
        });
        await entered.promise;
        const edit = f.edit({ expectedEnabled: true, enabled: false });
        release.resolve();
        expect(await submission).toMatchObject({
            success: true,
            value: "accepted",
            loginStatus: {
                isKnown: true,
                userId: f.userId,
                isRegistered: false,
            },
        });
        expect(await edit).toMatchObject({ success: true });
        const persist = vi.fn(async () => "unexpected");
        expect(
            await withParticipantStatementAdmission({ ...f.context, persist }),
        ).toEqual({
            success: false,
            reason: "participant_statements_disabled",
        });
        expect(persist).not.toHaveBeenCalled();
    });

    it("reads policy after waiting for an editor rather than using a joined stale value", async () => {
        const f = await fixture("polis");
        const locked = barrier();
        const release = barrier();
        const edit = db.transaction(async (tx) => {
            await tx
                .select()
                .from(schema.conversationTable)
                .where(eq(schema.conversationTable.id, f.conversation.id))
                .for("update");
            locked.resolve();
            await release.promise;
            await tx
                .update(schema.polisConversationConfigTable)
                .set({ allowParticipantStatements: false })
                .where(
                    eq(
                        schema.polisConversationConfigTable.id,
                        f.polisConfig?.id ?? -1,
                    ),
                );
        });
        await locked.promise;
        const persist = vi.fn(async () => "unexpected");
        const submission = withParticipantStatementAdmission({
            ...f.context,
            persist,
        });
        release.resolve();
        await edit;
        expect(await submission).toEqual({
            success: false,
            reason: "participant_statements_disabled",
        });
        expect(persist).not.toHaveBeenCalled();
    });

    it("keeps closed activities closed even when their statement policy is ON", async () => {
        const f = await fixture("polis");
        await db
            .update(schema.conversationTable)
            .set({ isClosed: true })
            .where(eq(schema.conversationTable.id, f.conversation.id));
        expect(
            await withParticipantStatementAdmission({
                ...f.context,
                persist: vi.fn(),
            }),
        ).toMatchObject({ success: false, reason: "conversation_closed" });
    });

    it("enforces policy and family through the real opinion-creation service without buffering a vote", async () => {
        const voteBuffer = createVoteBufferMock();
        const { f } = await publishedSeed(false);
        await f.edit({ expectedEnabled: true, enabled: false });
        const result = await postNewOpinion({
            ...f.context,
            isSeed: false,
            commentBody: "<p>A new statement</p>",
            useGoogleLanguageDetection: false,
            voteBuffer,
        });
        expect(result).toEqual({
            success: false,
            reason: "participant_statements_disabled",
        });
        const qv = await fixture("qv");
        expect(
            await postNewOpinion({
                ...qv.context,
                isSeed: false,
                commentBody: "<p>A new statement</p>",
                useGoogleLanguageDetection: false,
                voteBuffer,
            }),
        ).toEqual({
            success: false,
            reason: "participant_statements_unsupported",
        });
        expect(voteBuffer.add).not.toHaveBeenCalled();
        expect(
            await db
                .select()
                .from(schema.opinionTable)
                .where(
                    eq(schema.opinionTable.conversationId, f.conversation.id),
                ),
        ).toMatchObject([{ isSeed: true }]);
        await f.edit({ expectedEnabled: false, enabled: true });
        const accepted = await postNewOpinion({
            ...f.context,
            isSeed: false,
            commentBody: "<p>An accepted statement</p>",
            useGoogleLanguageDetection: false,
            voteBuffer,
        });
        expect(accepted).toMatchObject({
            success: true,
            displayedOpinionItem: {
                opinion: "<p>An accepted statement</p>",
                isSeed: false,
            },
        });
        expect(voteBuffer.add).toHaveBeenCalledOnce();
        expect(
            await db
                .select()
                .from(schema.opinionTable)
                .where(
                    eq(schema.opinionTable.conversationId, f.conversation.id),
                ),
        ).toHaveLength(2);
    });

    it("rolls unknown guest registration back when creation is disabled", async () => {
        const f = await fixture("pairwise");
        const didWrite = `did:key:unknown-${randomUUID()}`;
        expect(
            await withParticipantStatementAdmission({
                ...f.context,
                didWrite,
                persist: vi.fn(),
            }),
        ).toMatchObject({
            success: false,
            reason: "participant_statements_disabled",
        });
        expect(
            await db
                .select()
                .from(schema.deviceTable)
                .where(and(eq(schema.deviceTable.didWrite, didWrite))),
        ).toHaveLength(0);
    });

    it("rejects disabled submissions before language-provider work", async () => {
        const detect = vi.spyOn(
            languageMetadata,
            "resolveContentLanguageMetadata",
        );
        const f = await fixture("pairwise");
        await db
            .update(schema.conversationTable)
            .set({ dynamicTranslationEnabled: true })
            .where(eq(schema.conversationTable.id, f.conversation.id));
        expect(await f.submit()).toEqual({
            success: false,
            reason: "participant_statements_disabled",
        });
        expect(detect).not.toHaveBeenCalled();
    });

    it("rechecks policy after provider work without leaving a rejected guest account", async () => {
        const f = await fixture("pairwise");
        await f.edit({ expectedEnabled: false, enabled: true });
        expect(await f.submit()).toMatchObject({ success: true });
        expect(await f.submit({ statementBody: "<p>Add bike lanes</p>" })).toMatchObject({ success: true });
        const entered = barrier();
        const release = barrier();
        vi.spyOn(
            languageMetadata,
            "resolveContentLanguageMetadata",
        ).mockImplementation(async () => {
            entered.resolve();
            await release.promise;
            return languageMetadata.UNKNOWN_CONTENT_LANGUAGE_METADATA;
        });
        const didWrite = `did:key:provider-race-${randomUUID()}`;
        const submission = createComparisonStatement({
            ...f.context,
            didWrite,
            request: {
                conversationSlugId: f.conversation.slugId,
                statementBody: "<p>Keep transit affordable</p>",
            },
            googleCloudCredentials: undefined,
            valkey: undefined,
        });
        await entered.promise;
        await f.edit({ expectedEnabled: true, enabled: false });
        release.resolve();
        expect(await submission).toEqual({
            success: false,
            reason: "participant_statements_disabled",
        });
        expect(
            await db
                .select()
                .from(schema.deviceTable)
                .where(eq(schema.deviceTable.didWrite, didWrite)),
        ).toHaveLength(0);
        expect(
            await db
                .select()
                .from(schema.rankingItemTable)
                .where(
                    eq(
                        schema.rankingItemTable.conversationId,
                        f.conversation.id,
                    ),
                ),
        ).toHaveLength(2);
    });

    it("does not let a deleted account submit or re-register its existing device", async () => {
        const f = await fixture("polis");
        const persist = vi.fn();
        await db
            .update(schema.userTable)
            .set({ isDeleted: true })
            .where(eq(schema.userTable.id, f.userId));
        await expect(
            withParticipantStatementAdmission({
                ...f.context,
                persist,
            }),
        ).rejects.toMatchObject({ statusCode: 401 });
        expect(persist).not.toHaveBeenCalled();
        expect(
            first(
                await db
                    .select()
                    .from(schema.deviceTable)
                    .where(eq(schema.deviceTable.didWrite, f.context.didWrite)),
            ).userId,
        ).toBe(f.userId);
    });
});
