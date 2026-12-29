import { httpErrors } from "@fastify/sensible";
import { and, count, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    opinionContentTable,
    opinionModerationTable,
    opinionTable,
    userTable,
    voteContentTable,
    voteTable,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { getDeviceStatus } from "./authUtil.js";
import {
    countUnansweredOpinions,
    fetchOpinionsByPostId,
    postNewOpinion,
    publishedOpinionConversation,
    requirePolisConversation,
    requirePolisRow,
    type ResolveOpinionDisplayContentPreferences,
} from "./comment.js";
import { editOpinion } from "./opinionEdit.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";

interface Reader {
    db: PostgresJsDatabase;
    userId: string;
}

interface MappingTurnRequest {
    db: PostgresJsDatabase;
    userId: string | undefined;
    request: z.infer<typeof Dto.fetchNextUnansweredOpinionRequest>;
    resolveDisplayContentPreferences: ResolveOpinionDisplayContentPreferences;
}

async function selectMappingTurn({
    db,
    userId,
    request,
    resolveDisplayContentPreferences,
    postId,
}: MappingTurnRequest & { postId: number }): Promise<
    z.infer<typeof Dto.mappingTurnResponse>
> {
    const { items } = await fetchOpinionsByPostId({
        db,
        postId,
        personalizationUserId: userId,
        filterTarget:
            request.order === "discover"
                ? "unanswered_discover"
                : "unanswered_new",
        limit: 1,
        excludedOpinionSlugIds: request.excludedOpinionSlugIds,
        cursor: null,
        displayContentPreferences: {
            ...(await resolveDisplayContentPreferences({ db })),
            viewerUserId: userId,
        },
    });
    const opinion = items.values().next().value;
    return opinion === undefined
        ? { status: "caught_up" }
        : { status: "ready", opinion };
}

const ballotSnapshot = {
    isolationLevel: "repeatable read",
    accessMode: "read only",
} as const;

export async function readMappingPage({
    db,
    userId,
    request,
    limit,
    resolveDisplayContentPreferences,
}: Omit<MappingTurnRequest, "request"> & {
    request: z.infer<typeof Dto.fetchOpinionPageRequest>;
    limit: number;
}) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const postId = await requirePolisConversation({
            db: tx,
            conversationSlugId: request.conversationSlugId,
        });
        return await fetchOpinionsByPostId({
            db: tx,
            postId,
            includeViewerVote: true,
            filterTarget: request.filter,
            personalizationUserId: userId,
            limit,
            excludedOpinionSlugIds: [],
            cursor: request.cursor,
            displayContentPreferences: {
                ...(await resolveDisplayContentPreferences({ db: tx })),
                viewerUserId: userId,
            },
        });
    }, ballotSnapshot);
}

export async function readMappingTurn(input: MappingTurnRequest) {
    return await getPrimaryDatabase(input.db).transaction(async (db) => {
        const postId = await requirePolisConversation({
            db,
            conversationSlugId: input.request.conversationSlugId,
        });
        return await selectMappingTurn({ ...input, db, postId });
    }, ballotSnapshot);
}

export async function readNextUnansweredOpinion(
    input: MappingTurnRequest,
): Promise<z.infer<typeof Dto.fetchNextUnansweredOpinionResponse>> {
    const { conversationSlugId, excludedOpinionSlugIds } = input.request;
    return await getPrimaryDatabase(input.db).transaction(async (db) => {
        const postId = await requirePolisConversation({
            db,
            conversationSlugId,
        });
        const remainingCount = await countUnansweredOpinions({
            db,
            conversationSlugId,
            personalizationUserId: input.userId,
            excludedOpinionSlugIds,
        });
        if (!remainingCount) return { status: "caught_up", remainingCount: 0 };
        const turn = await selectMappingTurn({ ...input, db, postId });
        return turn.status === "ready"
            ? { ...turn, remainingCount }
            : { status: "caught_up", remainingCount: 0 };
    }, ballotSnapshot);
}

export async function readMappingBallot({
    db,
    conversationSlugId,
    userId,
    opinionSlugIds,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string | undefined;
    opinionSlugIds: string[];
}): Promise<z.infer<typeof Dto.mappingBallotResponse>> {
    const primary = getPrimaryDatabase(db);
    const conversation = publishedOpinionConversation({
        db: primary,
        conversationSlugId,
    });
    const eligible = and(
        eq(opinionTable.conversationId, conversation.conversationId),
        currentOpinionSourceCondition(),
        isNull(opinionModerationTable.id),
    );
    const moderation = and(
        eq(opinionModerationTable.opinionId, opinionTable.id),
        isNull(opinionModerationTable.deletedAt),
    );
    const activeVote =
        userId === undefined
            ? undefined
            : and(
                  eq(voteTable.authorId, userId),
                  eq(voteTable.opinionId, opinionTable.id),
                  isNotNull(voteTable.currentContentId),
              );
    const currentChoice = and(
        eq(voteContentTable.id, voteTable.currentContentId),
        eq(voteContentTable.opinionContentId, opinionTable.currentContentId),
    );
    const totals = primary
        .select({
            totalCount: count().as("total_count"),
            votedCount: (activeVote
                ? count(voteContentTable.id)
                : sql<number>`0`
            ).as("voted_count"),
        })
        .from(opinionTable)
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .leftJoin(opinionModerationTable, moderation)
        .where(eligible);
    const counts = (
        activeVote
            ? totals
                  .leftJoin(voteTable, activeVote)
                  .leftJoin(voteContentTable, currentChoice)
            : totals
    ).as("counts");
    const summary = primary
        .select()
        .from(conversation)
        .innerJoinLateral(counts, sql`true`);
    if (!activeVote || !opinionSlugIds.length) {
        const row = requirePolisRow((await summary).at(0));
        return { ...row.counts, votes: [] };
    }
    const choices = primary
        .select(mappingVoteFields)
        .from(opinionTable)
        .innerJoin(voteTable, activeVote)
        .innerJoin(voteContentTable, currentChoice)
        .innerJoin(
            opinionContentTable,
            eq(opinionContentTable.id, voteContentTable.opinionContentId),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .leftJoin(opinionModerationTable, moderation)
        .where(and(eligible, inArray(opinionTable.slugId, opinionSlugIds)))
        .as("choices");
    const rows = await summary.leftJoinLateral(choices, sql`true`);
    const row = requirePolisRow(rows.at(0));
    return {
        ...row.counts,
        votes: rows.flatMap(({ choices }) => (choices ? [choices] : [])),
    };
}

const mappingVoteFields = {
    opinionSlugId: opinionTable.slugId,
    sourceVersion: opinionContentTable.publicId,
    votingAction: voteContentTable.vote,
};

export async function readMappingVotes({
    db,
    userId,
    request,
}: Reader & { request: z.infer<typeof Dto.mappingVotesRequest> }) {
    const primary = getPrimaryDatabase(db);
    const conversation = publishedOpinionConversation({
        db: primary,
        conversationSlugId: request.conversationSlugId,
    });
    const choices = primary
        .select(mappingVoteFields)
        .from(voteTable)
        .innerJoin(
            voteContentTable,
            eq(voteContentTable.id, voteTable.currentContentId),
        )
        .innerJoin(opinionTable, eq(opinionTable.id, voteTable.opinionId))
        .innerJoin(
            opinionContentTable,
            eq(opinionContentTable.id, voteContentTable.opinionContentId),
        )
        .where(
            and(
                eq(voteTable.authorId, userId),
                eq(opinionTable.conversationId, conversation.conversationId),
                isNotNull(opinionTable.currentContentId),
                request.opinionSlugIds &&
                    inArray(opinionTable.slugId, request.opinionSlugIds),
            ),
        )
        .as("choices");
    const rows = await primary
        .select()
        .from(conversation)
        .leftJoinLateral(choices, sql`true`);
    requirePolisRow(rows.at(0));
    return rows.flatMap(({ choices }) => (choices ? [choices] : []));
}

export async function readMappingOpinionOutcome({
    db,
    userId,
    request,
}: Reader & {
    request: z.infer<typeof Dto.mappingOpinionOutcomeRequest>;
}): Promise<z.infer<typeof Dto.mappingOpinionOutcomeResponse>> {
    const primary = getPrimaryDatabase(db);
    const conversationId = await requirePolisConversation({
        db: primary,
        conversationSlugId: request.conversationSlugId,
    });
    // The immutable content UUID is known before sending. A later edit must
    // not obscure a successful submission or make identical text a receipt.
    const rows = await primary
        .select({ opinionSlugId: opinionTable.slugId })
        .from(opinionContentTable)
        .innerJoin(
            opinionTable,
            eq(opinionTable.id, opinionContentTable.opinionId),
        )
        .where(
            and(
                eq(opinionTable.conversationId, conversationId),
                eq(opinionTable.authorId, userId),
                eq(opinionContentTable.publicId, request.newSourceVersion),
                eq(opinionTable.isSeed, false),
                isNotNull(opinionTable.currentContentId),
            ),
        );
    const saved = rows.at(0);
    return saved
        ? { published: true, opinionSlugId: saved.opinionSlugId }
        : { published: false };
}

type Publication = Pick<
    Parameters<typeof editOpinion>[0],
    | "db"
    | "voteBuffer"
    | "displayLanguage"
    | "googleCloudCredentials"
    | "enqueueTranslationWork"
> & {
    request: z.infer<typeof Dto.mappingOpinionPublicationRequest>;
    didWrite: string;
    userAgent: string;
    realtimeSSEManager: RealtimeSSEManager;
};

export async function publishMappingOpinion({
    request,
    db,
    didWrite,
    userAgent,
    realtimeSSEManager,
    displayLanguage,
    voteBuffer,
    googleCloudCredentials,
    enqueueTranslationWork,
}: Publication): Promise<
    z.infer<typeof Dto.mappingOpinionPublicationResponse>
> {
    const { conversationSlugId, target, opinionBody, newSourceVersion } =
        request;
    await requirePolisConversation({ db, conversationSlugId });
    const now = new Date();
    if (target.kind === "create") {
        const result = await postNewOpinion({
            db,
            conversationSlugId,
            commentBody: opinionBody,
            newSourceVersion,
            didWrite,
            userAgent,
            now,
            currentDisplayLanguage: displayLanguage,
            voteBuffer,
            isSeed: false,
            googleCloudCredentials,
            realtimeSSEManager,
        });
        return result.success
            ? { success: true, opinionSlugId: result.opinionSlugId }
            : {
                  success: false,
                  reason:
                      result.reason === "conversation_closed"
                          ? result.reason
                          : "unavailable",
              };
    }
    const viewer = await getDeviceStatus({
        db: getPrimaryDatabase(db),
        didWrite,
        now,
    });
    if (!viewer.isKnown || (viewer.isRegistered && !viewer.isLoggedIn))
        throw httpErrors.unauthorized("Account unavailable");
    const result = await editOpinion({
        db,
        userId: viewer.userId,
        voteBuffer,
        googleCloudCredentials,
        enqueueTranslationWork,
        displayLanguage,
        spokenLanguages: [displayLanguage],
        request: {
            opinionSlugId: target.opinionSlugId,
            sourceVersion: target.sourceVersion,
            opinionBody,
        },
        participant: { didWrite, conversationSlugId, newSourceVersion },
    });
    if (result.success)
        return { success: true, opinionSlugId: target.opinionSlugId };
    return {
        success: false,
        reason:
            result.reason === "version_conflict"
                ? "changed"
                : result.reason === "has_votes"
                  ? "has_votes"
                  : "unavailable",
    };
}
