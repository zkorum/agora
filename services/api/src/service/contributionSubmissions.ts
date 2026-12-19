import { httpErrors } from "@fastify/sensible";
import { selectedForAmendment } from "./gatheringEligibility.js";
import { notifyContributionDecision } from "./contributionDecision.js";
import { getDeviceStatus } from "./authUtil.js";
import {
    and,
    exists,
    lt,
    desc,
    eq,
    inArray,
    isNotNull,
    isNull,
    ne,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import { parseGatheringAnswers } from "@/shared/gathering.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    projectTable,
    userTable,
    opinionSubmissionTable,
    prioritizationItemSubmissionTable,
    gatheringResponseSubmissionTable,
    gatheringResponseSubmissionAnswerTable as answer,
    gatheringFieldTable,
    gatheringResponseTable,
    gatheringResponseContentTable,
    opinionContentTable,
    gatheringConfigTable,
} from "@/shared-backend/schema.js";
import {
    lockGatheringIdentity,
    readGatheringFormat,
} from "./gatheringAccess.js";
import { getProjectCapabilitiesById } from "./projectAccess.js";
import {
    checkConversationParticipation,
    resolveConversationParticipation,
} from "./participationGate.js";
import { fetchParticipantStatementPolicy } from "./participantStatementAdmission.js";
import { requireParticipationAllowed } from "./participationRestriction.js";
import { normalizeUserRichTextInput } from "./richText.js";
import { requiresContributionApproval } from "./preModerationPolicy.js";
import { postNewOpinion } from "./comment.js";
import { useCommonPost } from "./common.js";
import { publishComparisonStatement } from "./comparisonStatements.js";
import { nativeRankingItemContent } from "./rankingItem.js";
import { scheduleRankingStatsRefresh } from "./comparisonQueue.js";
import { resolveContentLanguageMetadata } from "./contentLanguageMetadata.js";
import { lockGatheringConversation } from "./gatheringAccess.js";
import {
    insertGatheringResponse,
    saveGatheringVersion,
} from "./gatheringPersistence.js";
import {
    publishReviewedOpinionRevision,
    reviewedOpinionTarget,
} from "./opinionEdit.js";
import { queuePublicGatheringResponseChange } from "./gathering.js";
import { opinionTable } from "@/shared-backend/schema.js";
import type { VoteBuffer } from "./voteBuffer.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { matchesModerationText } from "./moderationSearch.js";

export interface Context {
    db: PostgresJsDatabase;
    didWrite: string;
}
type Save = z.infer<typeof Dto.contributionSubmissionSaveRequest>;
type Read = z.infer<typeof Dto.contributionSubmissionReadRequest>;
type Change = z.infer<typeof Dto.contributionSubmissionChangeRequest>;
export type Receipt = z.infer<typeof Dto.contributionSubmissionReceipt>;

export async function scope({
    tx,
    didWrite,
    conversationSlugId,
    audience,
    write,
    snapshot = false,
}: Omit<Context, "db"> &
    Pick<Read, "conversationSlugId" | "audience"> & {
        tx: PostgresTransaction;
        write: boolean;
        snapshot?: boolean;
    }) {
    const identity = snapshot
        ? await getDeviceStatus({ db: tx, didWrite, now: new Date() })
        : await lockGatheringIdentity({ tx, didWrite });
    if (!identity?.isKnown) throw httpErrors.unauthorized();
    const query = tx
        .select({
            id: conversationTable.id,
            projectId: conversationTable.projectId,
            contentId: conversationTable.currentContentId,
            isClosed: conversationTable.isClosed,
            polisConfigId: conversationTable.polisConfigId,
            rankingConfigId: conversationTable.rankingConfigId,
            qvConfigId: conversationTable.creditVotingConfigId,
            gatheringConfigId: conversationTable.gatheringConfigId,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                isNull(projectTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
                eq(conversationTable.isImporting, false),
            ),
        );
    const conversations = await (snapshot
        ? query
        : query.for(write ? "no key update" : "share", {
              of: conversationTable,
          }));
    const conversation = conversations.at(0);
    if (!conversation) throw httpErrors.notFound();
    if (conversation.qvConfigId !== null && !snapshot)
        throw httpErrors.notFound();
    if (audience === "facilitator") {
        const capabilities = await getProjectCapabilitiesById({
            db: tx,
            userId: identity.userId,
            projectIds: [conversation.projectId],
            requestedCapabilities: ["conversation_moderate"],
        });
        if (
            !capabilities
                .get(conversation.projectId)
                ?.has("conversation_moderate")
        )
            throw httpErrors.forbidden();
    }
    const table =
        conversation.polisConfigId !== null
            ? opinionSubmissionTable
            : conversation.gatheringConfigId !== null
              ? gatheringResponseSubmissionTable
              : prioritizationItemSubmissionTable;
    return { conversation, identity, table };
}

export async function saveContributionSubmission({
    db,
    didWrite,
    request,
    admission,
    voteBuffer,
}: Context & {
    request: Save;
    voteBuffer: VoteBuffer;
    admission?: Pick<
        Parameters<typeof checkConversationParticipation>[0],
        "userAgent" | "currentDisplayLanguage"
    >;
}) {
    const { conversationSlugId, submissionSlugId, expectedRevision, body } =
        request;
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        if (admission && expectedRevision === 0) {
            const result = await checkConversationParticipation({
                action: "contribution",
                db: tx,
                conversationSlugId,
                didWrite,
                now: new Date(),
                ...admission,
            });
            if (!result.success) throw httpErrors.forbidden(result.reason);
        }
        const { conversation, identity, table } = await scope({
            tx,
            didWrite,
            conversationSlugId,
            audience: "author",
            write: true,
        });
        const eligibility = await resolveConversationParticipation({
            action: "contribution",
            db: tx,
            conversationSlugId,
            deviceStatus: identity,
        });
        if (!eligibility.success)
            throw httpErrors.forbidden(eligibility.reason);
        const conversationId = conversation.id;
        const authorId = identity.userId;
        const common = { conversationId, authorId, slugId: submissionSlugId };
        const create = expectedRevision === 0;
        if (
            create &&
            !(await requiresContributionApproval({ tx, conversationId }))
        )
            throw httpErrors.conflict("Approval setting changed");
        const match = and(
            eq(table.authorId, authorId),
            eq(table.conversationId, conversationId),
            eq(table.slugId, submissionSlugId),
            eq(table.status, "pending"),
            eq(table.revision, expectedRevision),
        );
        const next = { revision: expectedRevision + 1, updatedAt: new Date() };
        if (body.kind === "gatheringResponse") {
            const configId = conversation.gatheringConfigId;
            if (configId === null) throw httpErrors.badRequest();
            const configs = await tx
                .select()
                .from(gatheringConfigTable)
                .where(eq(gatheringConfigTable.id, configId));
            if (
                !configs.at(0)?.allowNewResponses &&
                !body.sourceVersion &&
                create &&
                !(await selectedForAmendment({
                    tx,
                    conversationId,
                    userId: authorId,
                }))
            )
                throw httpErrors.forbidden();
            const existing = await tx
                .select({
                    id: gatheringResponseTable.id,
                    current: gatheringResponseTable.currentContentId,
                    version: gatheringResponseContentTable.publicId,
                    deleted: gatheringResponseTable.deletedAt,
                    hidden: gatheringResponseTable.accountHiddenAt,
                    moderation: gatheringResponseTable.moderation,
                })
                .from(gatheringResponseTable)
                .leftJoin(
                    gatheringResponseContentTable,
                    eq(
                        gatheringResponseContentTable.id,
                        gatheringResponseTable.currentContentId,
                    ),
                )
                .where(
                    and(
                        eq(
                            gatheringResponseTable.conversationId,
                            conversationId,
                        ),
                        eq(gatheringResponseTable.authorId, authorId),
                        eq(gatheringResponseTable.isSeed, false),
                        isNull(gatheringResponseTable.deletedAt),
                    ),
                );
            const target = existing.at(0);
            if (
                create &&
                (target?.version !== body.sourceVersion ||
                    target?.deleted ||
                    target?.hidden ||
                    target?.moderation === "hide")
            )
                throw httpErrors.conflict("Response already exists");
            const format = await readGatheringFormat({ tx, configId });
            let answers;
            try {
                answers = parseGatheringAnswers({
                    format,
                    answers: body.answers,
                });
            } catch {
                throw httpErrors.badRequest("Invalid Gathering answers");
            }
            const gathering = gatheringResponseSubmissionTable;
            const savedRows = create
                ? await tx
                      .insert(gathering)
                      .values({
                          ...common,
                          configId,
                          responseId: target?.id,
                          baseContentId: target?.current,
                      })
                      .onConflictDoNothing()
                      .returning({ id: gathering.id })
                : await tx
                      .update(gathering)
                      .set(next)
                      .where(match)
                      .returning({ id: gathering.id });
            const saved = savedRows.at(0);
            if (!saved) throw httpErrors.conflict("Submission changed");
            await tx
                .insert(answer)
                .values(
                    answers.map((field) => ({
                        ...field,
                        configId,
                        submissionId: saved.id,
                    })),
                )
                .onConflictDoUpdate({
                    target: [answer.submissionId, answer.fieldId],
                    set: { value: sql`excluded.value` },
                });
        } else {
            const isOpinion = body.kind === "opinion";
            const policy = await fetchParticipantStatementPolicy({
                db: tx,
                conversationSlugId,
                family: isOpinion ? "polis" : "comparisons",
            });
            if (!policy.success) throw httpErrors.forbidden(policy.reason);
            const normalized = normalizeUserRichTextInput({
                html: body.content,
                validationMode: isOpinion ? "opinion" : "ranking_item",
            });
            if (!normalized.success)
                throw httpErrors.badRequest(normalized.reason);
            const content = normalized.content.html;
            const { polisConfigId, rankingConfigId } = conversation;
            if (isOpinion && polisConfigId !== null) {
                const opinion = opinionSubmissionTable;
                const target =
                    create && body.sourceVersion
                        ? await reviewedOpinionTarget({
                              db: tx,
                              userId: authorId,
                              conversationId,
                              sourceVersion: body.sourceVersion,
                              voteBuffer,
                          })
                        : undefined;
                if (
                    create &&
                    body.sourceVersion &&
                    (!target || target.content === content)
                )
                    throw httpErrors.conflict("Statement changed");
                const saved = create
                    ? await tx
                          .insert(opinion)
                          .values({
                              ...common,
                              content,
                              polisConfigId,
                              opinionId: target?.id,
                              baseContentId: target?.contentId,
                          })
                          .onConflictDoNothing()
                    : await tx
                          .update(opinion)
                          .set({ ...next, content })
                          .where(match);
                if (!saved.count)
                    throw httpErrors.conflict("Submission changed");
            } else if (!isOpinion && rankingConfigId !== null) {
                const item = prioritizationItemSubmissionTable;
                const saved = create
                    ? await tx
                          .insert(item)
                          .values({ ...common, content, rankingConfigId })
                          .onConflictDoNothing()
                    : await tx
                          .update(item)
                          .set({ ...next, content })
                          .where(match);
                if (!saved.count)
                    throw httpErrors.conflict("Submission changed");
            } else throw httpErrors.badRequest();
        }
        return { revision: next.revision };
    });
}

export type SubmissionScope = Awaited<ReturnType<typeof scope>>;
export const pageSize = 30;

export function submissionSearch({
    tx,
    table,
    search,
}: {
    tx: PostgresTransaction;
    table: SubmissionScope["table"];
    search?: string;
}) {
    if (!search) return undefined;
    return "content" in table
        ? matchesModerationText({ search, html: table.content })
        : exists(
              tx
                  .select({ id: answer.submissionId })
                  .from(answer)
                  .where(
                      and(
                          eq(answer.submissionId, table.id),
                          matchesModerationText({ search, text: answer.value }),
                      ),
                  ),
          );
}

// Resolve anchors independently of their current status. An approval or
// withdrawal of the last row on a page must not break the next read.
export async function anchorId({
    tx,
    scope: { conversation, table, identity },
    slugId,
    author,
}: {
    tx: PostgresTransaction;
    scope: SubmissionScope;
    slugId: string;
    author: boolean;
}) {
    const anchor = (
        await tx
            .select({ id: table.id })
            .from(table)
            .where(
                and(
                    eq(table.slugId, slugId),
                    eq(table.conversationId, conversation.id),
                    author ? eq(table.authorId, identity.userId) : undefined,
                ),
            )
    ).at(0);
    if (!anchor) throw httpErrors.notFound();
    return anchor.id;
}

export async function readContributionSubmissions({
    db,
    didWrite,
    request,
}: Context & { request: Read }) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const access = await scope({
            tx,
            didWrite,
            ...request,
            write: false,
        });
        const page = await readSubmissionPage({
            tx,
            access,
            author: request.audience === "author",
            submissionSlugId: request.submissionSlugId,
            before: request.beforeSubmissionSlugId,
            limit: pageSize,
        });
        // Approval and withdrawal remove rows from the caller's list. A missing
        // row alone cannot confirm a lost response. Return no wording here.
        const { table, conversation, identity } = access;
        const resolved =
            request.submissionSlugId === undefined ||
            (request.audience === "author" && page.submissions.length > 0)
                ? undefined
                : (
                      await tx
                          .select({
                              revision: table.revision,
                              status: table.status,
                          })
                          .from(table)
                          .innerJoin(
                              userTable,
                              eq(userTable.id, table.authorId),
                          )
                          .where(
                              and(
                                  eq(userTable.isDeleted, false),
                                  isNull(userTable.authRestrictedAt),
                                  eq(table.conversationId, conversation.id),
                                  eq(table.slugId, request.submissionSlugId),
                                  request.audience === "author"
                                      ? and(
                                            eq(table.authorId, identity.userId),
                                            eq(table.status, "withdrawn"),
                                        )
                                      : and(
                                            eq(
                                                table.reviewedByUserId,
                                                identity.userId,
                                            ),
                                            inArray(table.status, [
                                                "approved",
                                                "rejected",
                                            ]),
                                        ),
                              ),
                          )
                  ).at(0);
        return {
            resolution:
                resolved && resolved.status !== "pending"
                    ? { revision: resolved.revision, status: resolved.status }
                    : undefined,
            approvalRequired: await requiresContributionApproval({
                tx,
                conversationId: access.conversation.id,
            }),
            submissions: page.submissions,
            nextSubmissionSlugId: page.more
                ? page.submissions.at(-1)?.submissionSlugId
                : undefined,
        };
    });
}

export async function readSubmissionPage({
    tx,
    access,
    author,
    submissionSlugId,
    before,
    limit,
    status,
    search,
    matchedIds,
}: {
    tx: PostgresTransaction;
    access: SubmissionScope;
    author: boolean;
    submissionSlugId?: string;
    before?: string;
    limit: number;
    status?: "pending" | "rejected";
    search?: string;
    matchedIds?: number[];
}) {
    const { conversation, identity, table } = access;
    const cursor = before
        ? await anchorId({ tx, scope: access, slugId: before, author })
        : undefined;
    const rows = await tx
        .select({
            id: table.id,
            submissionSlugId: table.slugId,
            revision: table.revision,
            status: table.status,
            rejectionReason: table.rejectionReason,
            baseVersion: gatheringResponseContentTable.publicId,
            ...("content" in table ? { content: table.content } : {}),
        })
        .from(table)
        .leftJoin(
            gatheringResponseContentTable,
            table === gatheringResponseSubmissionTable
                ? eq(gatheringResponseContentTable.id, table.baseContentId)
                : sql`false`,
        )
        .innerJoin(userTable, eq(userTable.id, table.authorId))
        .where(
            and(
                eq(table.conversationId, conversation.id),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
                ne(table.status, "withdrawn"),
                author
                    ? eq(table.authorId, identity.userId)
                    : ne(table.status, "approved"),
                cursor !== undefined ? lt(table.id, cursor) : undefined,
                status ? eq(table.status, status) : undefined,
                matchedIds
                    ? inArray(table.id, matchedIds)
                    : submissionSearch({ tx, table, search }),
                submissionSlugId !== undefined
                    ? eq(table.slugId, submissionSlugId)
                    : undefined,
            ),
        )
        .orderBy(desc(table.id))
        .limit(limit + 1);
    const more = rows.length > limit;
    if (more) rows.pop();
    return { submissions: await submissionReceipts({ tx, table, rows }), more };
}

export async function submissionReceipts({
    tx,
    table,
    rows,
}: {
    tx: PostgresTransaction;
    table: SubmissionScope["table"];
    rows: (Omit<Receipt, "body" | "status"> & {
        id: number;
        status: Receipt["status"] | "withdrawn";
        content?: string;
        baseVersion?: string | null;
    })[];
}) {
    const answers = new Map<number, { fieldId: string; value: string }[]>();
    if (table === gatheringResponseSubmissionTable && rows.length) {
        const fields = await tx
            .select({
                id: answer.submissionId,
                fieldId: answer.fieldId,
                value: answer.value,
            })
            .from(answer)
            .innerJoin(
                gatheringFieldTable,
                eq(gatheringFieldTable.id, answer.fieldId),
            )
            .where(
                inArray(
                    answer.submissionId,
                    rows.map((row) => row.id),
                ),
            )
            .orderBy(gatheringFieldTable.position);
        for (const { id, ...field } of fields)
            answers.set(id, [...(answers.get(id) ?? []), field]);
    }
    const submissions: Receipt[] = [];
    for (const {
        id,
        submissionSlugId,
        status,
        revision,
        rejectionReason,
        baseVersion,
        content,
    } of rows) {
        if (status === "withdrawn") continue;
        const body: Receipt["body"] =
            content === undefined
                ? {
                      kind: "gatheringResponse",
                      answers: answers.get(id) ?? [],
                      sourceVersion: baseVersion ?? undefined,
                  }
                : {
                      kind:
                          table === opinionSubmissionTable
                              ? "opinion"
                              : "prioritizationItem",
                      content,
                  };
        submissions.push({
            submissionSlugId,
            revision,
            status,
            rejectionReason,
            body,
        });
    }
    return submissions;
}

export async function changeContributionSubmission({
    db,
    didWrite,
    request,
}: Context & {
    request: Change & {
        change: Exclude<Change["change"], { action: "approve" }>;
    };
}) {
    const { change, conversationSlugId, submissionSlugId, expectedRevision } =
        request;
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const { conversation, identity, table } = await scope({
            tx,
            didWrite,
            conversationSlugId,
            audience: change.action === "withdraw" ? "author" : "facilitator",
            write: true,
        });
        const now = new Date();
        const savedRows = await tx
            .update(table)
            .set({
                resolvedAt: now,
                updatedAt: now,
                status: change.action === "withdraw" ? "withdrawn" : "rejected",
                reviewedByUserId:
                    change.action === "reject" ? identity.userId : null,
                rejectionReason:
                    change.action === "reject" ? change.reason : null,
            })
            .where(
                and(
                    eq(table.conversationId, conversation.id),
                    eq(table.slugId, submissionSlugId),
                    eq(table.status, "pending"),
                    eq(table.revision, expectedRevision),
                    change.action === "withdraw"
                        ? eq(table.authorId, identity.userId)
                        : inArray(
                              table.authorId,
                              tx
                                  .select({ id: userTable.id })
                                  .from(userTable)
                                  .where(
                                      and(
                                          eq(userTable.isDeleted, false),
                                          isNull(userTable.authRestrictedAt),
                                      ),
                                  ),
                          ),
                ),
            )
            .returning({
                revision: table.revision,
                id: table.id,
                authorId: table.authorId,
            });
        const saved = savedRows.at(0);
        if (!saved) throw httpErrors.conflict("Submission changed");
        if (change.action === "reject" && saved.authorId)
            await notifyContributionDecision({
                tx,
                authorId: saved.authorId,
                table,
                submissionId: saved.id,
                decision: "rejected",
            });
        return { revision: saved.revision };
    });
}

export async function approveContributionSubmission({
    db,
    didWrite,
    request,
    voteBuffer,
    valkey,
    realtimeSSEManager,
}: Context & {
    request: Omit<Change, "change">;
    voteBuffer: VoteBuffer;
    valkey: Valkey | undefined;
    realtimeSSEManager?: RealtimeSSEManager;
}) {
    const { conversationSlugId, submissionSlugId, expectedRevision } = request;
    const effects: (() => Promise<void>)[] = [];
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const { conversation, identity, table } = await scope({
            tx,
            didWrite,
            conversationSlugId,
            audience: "facilitator",
            write: true,
        });
        const conversationId = conversation.id;
        const conversationContentId = conversation.contentId;
        if (
            conversationContentId === null ||
            conversation.isClosed ||
            (await useCommonPost().isConversationIdLocked({
                db: tx,
                conversationId,
            }))
        )
            throw httpErrors.conflict("Activity unavailable");
        const pending = (
            await tx
                .select({
                    id: table.id,
                    authorId: userTable.id,
                    baseContentId: table.baseContentId,
                    ...("content" in table ? { content: table.content } : {}),
                })
                .from(table)
                .innerJoin(userTable, eq(userTable.id, table.authorId))
                .where(
                    and(
                        eq(table.conversationId, conversationId),
                        eq(table.slugId, submissionSlugId),
                        eq(table.revision, expectedRevision),
                        eq(table.status, "pending"),
                        eq(userTable.isDeleted, false),
                        isNull(userTable.authRestrictedAt),
                    ),
                )
                // Edits lock the author before the activity. We hold the
                // activity already, so return a conflict rather than wait.
                .for("no key update", { skipLocked: true })
        ).at(0);
        if (!pending) throw httpErrors.conflict("Submission changed");
        const { authorId, id } = pending;
        await requireParticipationAllowed({
            db: tx,
            conversationId,
            userId: authorId,
            action: "contribution",
        });
        await notifyContributionDecision({
            tx,
            authorId,
            table,
            submissionId: id,
            decision: "approved",
        });
        const now = new Date();
        const approved = {
            status: "approved",
            updatedAt: now,
            resolvedAt: now,
            reviewedByUserId: identity.userId,
        } satisfies Partial<typeof opinionSubmissionTable.$inferInsert>;
        if (table === gatheringResponseSubmissionTable) {
            const gathering = await lockGatheringConversation({
                tx,
                conversationSlugId,
                accessMode: "write",
            });
            const configId = gathering.config.id;
            const fields = await tx
                .select({ fieldId: answer.fieldId, value: answer.value })
                .from(answer)
                .where(eq(answer.submissionId, id));
            if (!fields.some(({ value }) => value.trim().length > 0))
                throw httpErrors.conflict("Cannot approve a blank Gathering response");
            const answers = parseGatheringAnswers({
                format: await readGatheringFormat({ tx, configId }),
                answers: fields,
            });
            const previous = (
                await tx
                    .select()
                    .from(gatheringResponseTable)
                    .where(
                        and(
                            eq(
                                gatheringResponseTable.conversationId,
                                conversationId,
                            ),
                            eq(gatheringResponseTable.authorId, authorId),
                            eq(gatheringResponseTable.isSeed, false),
                            isNull(gatheringResponseTable.deletedAt),
                        ),
                    )
                    .for("update")
            ).at(0);
            if (
                previous
                    ? previous.currentContentId === null ||
                      previous.currentContentId !== pending.baseContentId ||
                      previous.deletedAt ||
                      previous.accountHiddenAt ||
                      previous.moderation === "hide"
                    : pending.baseContentId !== null
            )
                throw httpErrors.conflict("Response changed");
            const { response, content } = previous
                ? {
                      response: previous,
                      content: await saveGatheringVersion({
                          tx,
                          response: previous,
                          answers,
                      }),
                  }
                : await insertGatheringResponse({
                      tx,
                      conversationId,
                      configId,
                      answers,
                      owner: { isSeed: false, authorId },
                  });
            await tx
                .update(gatheringResponseSubmissionTable)
                .set({
                    ...approved,
                    responseId: response.id,
                    publishedContentId: content.id,
                })
                .where(eq(gatheringResponseSubmissionTable.id, id));
            await tx
                .update(conversationTable)
                .set({ lastReactedAt: now })
                .where(eq(conversationTable.id, conversationId));
            if (response.moderation === null)
                await queuePublicGatheringResponseChange({
                    tx,
                    conversation: gathering,
                });
            return;
        }
        const mapping = table === opinionSubmissionTable;
        if (pending.content === undefined) throw httpErrors.conflict();
        const normalized = normalizeUserRichTextInput({
            html: pending.content,
            validationMode: mapping ? "opinion" : "ranking_item",
        });
        if (!normalized.success || normalized.content.html !== pending.content)
            throw httpErrors.conflict("Wording changed");
        const sourceLanguageMetadata = await resolveContentLanguageMetadata({
            text: normalized.content.plainText,
            googleCloudCredentials: undefined,
            useGoogleLanguageDetection: false,
        });
        if (mapping) {
            if (pending.baseContentId !== null) {
                const base = (
                    await tx
                        .select({ sourceVersion: opinionContentTable.publicId })
                        .from(opinionContentTable)
                        .where(
                            eq(opinionContentTable.id, pending.baseContentId),
                        )
                ).at(0);
                if (!base) throw httpErrors.conflict();
                const updated = await publishReviewedOpinionRevision({
                    tx,
                    userId: authorId,
                    conversationId,
                    sourceVersion: base.sourceVersion,
                    voteBuffer,
                    content: normalized.content,
                    language: sourceLanguageMetadata,
                });
                if (!updated) throw httpErrors.conflict("Statement changed");
                await tx
                    .update(opinionSubmissionTable)
                    .set({ ...approved, publishedContentId: updated.id })
                    .where(eq(opinionSubmissionTable.id, id));
                return;
            }
            const created = await postNewOpinion({
                db,
                tx,
                conversationSlugId,
                now,
                isSeed: false,
                voteBuffer,
                realtimeSSEManager,
                normalizedContent: {
                    ...normalized.content,
                    sourceLanguageMetadata,
                },
                conversationMetadata: {
                    conversationId,
                    conversationContentId,
                    conversationAuthorId: authorId,
                },
                afterApproval: (effect) => effects.push(effect),
            });
            if (!created.success) throw httpErrors.conflict();
            const opinion = (
                await tx
                    .select({
                        opinionId: opinionTable.id,
                        publishedContentId: opinionTable.currentContentId,
                    })
                    .from(opinionTable)
                    .where(eq(opinionTable.slugId, created.opinionSlugId))
            ).at(0);
            if (!opinion?.publishedContentId) throw httpErrors.conflict();
            await tx
                .update(opinionSubmissionTable)
                .set({ ...approved, ...opinion })
                .where(eq(opinionSubmissionTable.id, id));
        } else {
            const policy = await fetchParticipantStatementPolicy({
                db: tx,
                conversationSlugId,
                family: "comparisons",
            });
            if (!policy.success) throw httpErrors.conflict();
            const { item } = await publishComparisonStatement({
                tx,
                conversationId,
                conversationSlugId,
                conversationContentId,
                authorId,
                now,
                normalizedContent: nativeRankingItemContent({
                    document: {
                        content: pending.content,
                        contentPlainText: normalized.content.plainText,
                    },
                    sourceLanguageMetadata,
                }),
            });
            await tx
                .update(prioritizationItemSubmissionTable)
                .set({
                    ...approved,
                    rankingItemId: item.itemId,
                    publishedContentId: item.contentSource.contentId,
                })
                .where(eq(prioritizationItemSubmissionTable.id, id));
            effects.push(() =>
                scheduleRankingStatsRefresh({
                    valkey,
                    conversationId,
                    conversationSlugId,
                }),
            );
        }
    });
    for (const effect of effects) await effect();
    return { revision: expectedRevision };
}
