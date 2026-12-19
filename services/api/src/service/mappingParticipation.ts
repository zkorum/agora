import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    opinionContentTable,
    opinionTable,
    voteContentTable,
    voteTable,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { getDeviceStatus } from "./authUtil.js";
import {
    countUnansweredOpinions,
    fetchOpinionsByPostId,
    postNewOpinion,
    requirePolisConversation,
    type ResolveOpinionDisplayContentPreferences,
} from "./comment.js";
import { editOpinion } from "./opinionEdit.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";

interface Reader {
    db: PostgresJsDatabase;
    userId: string;
}

export async function readNextUnansweredOpinion({
    db,
    userId,
    request,
    resolveDisplayContentPreferences,
}: {
    db: PostgresJsDatabase;
    userId: string | undefined;
    request: z.infer<typeof Dto.fetchNextUnansweredOpinionRequest>;
    resolveDisplayContentPreferences: ResolveOpinionDisplayContentPreferences;
}): Promise<z.infer<typeof Dto.fetchNextUnansweredOpinionResponse>> {
    const { conversationSlugId, order, excludedOpinionSlugIds } = request;
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const postId = await requirePolisConversation({
                db: tx,
                conversationSlugId,
            });
            const remainingCount = await countUnansweredOpinions({
                db: tx,
                conversationSlugId,
                personalizationUserId: userId,
                excludedOpinionSlugIds,
            });
            if (remainingCount === 0)
                return { status: "caught_up", remainingCount: 0 };
            const { items } = await fetchOpinionsByPostId({
                db: tx,
                postId,
                personalizationUserId: userId,
                filterTarget:
                    order === "discover"
                        ? "unanswered_discover"
                        : "unanswered_new",
                limit: 1,
                excludedOpinionSlugIds,
                cursor: null,
                displayContentPreferences: {
                    ...(await resolveDisplayContentPreferences({ db: tx })),
                    viewerUserId: userId,
                },
            });
            const opinion = items.values().next().value;
            return opinion === undefined
                ? { status: "caught_up", remainingCount: 0 }
                : { status: "ready", opinion, remainingCount };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readMappingVotes({
    db,
    userId,
    request,
}: Reader & { request: z.infer<typeof Dto.mappingVotesRequest> }) {
    const primary = getPrimaryDatabase(db);
    const conversationId = await requirePolisConversation({
        db: primary,
        conversationSlugId: request.conversationSlugId,
    });
    // Join the wording that was voted on, not the latest edited version.
    return await primary
        .select({
            opinionSlugId: opinionTable.slugId,
            sourceVersion: opinionContentTable.publicId,
            votingAction: voteContentTable.vote,
        })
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
                eq(opinionTable.conversationId, conversationId),
                isNotNull(opinionTable.currentContentId),
                request.opinionSlugIds &&
                    inArray(opinionTable.slugId, request.opinionSlugIds),
            ),
        );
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
