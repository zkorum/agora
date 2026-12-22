import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import type { z } from "zod";
import {
    Dto,
    type UpdateConversationRequest,
    type UpdateConversationResponse,
} from "@/shared/types/dto.js";
import {
    qvConfigTable,
    rankingItemContentTable,
    rankingItemTable,
    userTable,
} from "@/shared-backend/schema.js";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    createRankingItems,
    nativeRankingItemContent,
    rankingItemVersionValues,
    type NormalizedRankingItemContent,
} from "./rankingItem.js";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import { getDuplicateSeedOpinionIndexes } from "@/shared/seedOpinions.js";
import {
    resolveContentLanguageMetadata,
    type ContentLanguageMetadataResolver,
} from "./contentLanguageMetadata.js";
import { normalizeUserRichTextInput } from "./richText.js";
import { httpErrors } from "@fastify/sensible";
import type { RankingItemContentSource } from "./contentTranslation.js";
import { queueSourceInvalidationEvent } from "./realtimeEventOutbox.js";

type QvItemList = z.infer<typeof Dto.qvItemList>;
type ItemUpdate = NonNullable<UpdateConversationRequest["qvStatementUpdate"]>;
type ItemChange = ItemUpdate["changes"][number];
type NormalizedItemChange =
    | Extract<ItemChange, { action: "delete" }>
    | { action: "add"; content: NormalizedRankingItemContent }
    | (Omit<Extract<ItemChange, { action: "edit" }>, "content"> & {
          content: NormalizedRankingItemContent;
      });
export type NormalizedQvItemUpdate = Omit<ItemUpdate, "changes"> & {
    changes: NormalizedItemChange[];
};
type Failure = Extract<
    UpdateConversationResponse,
    { reason: "qv_statement_change_rejected" }
>;
type PreparedChange =
    | { action: "add"; content: NormalizedRankingItemContent }
    | {
          action: "edit";
          id: number;
          slugId: string;
          content: NormalizedRankingItemContent;
          originKind: "adaptation" | null;
      }
    | { action: "delete"; id: number };

function parseQvItemDocument(item: z.infer<typeof Dto.qvItemInput>) {
    const result = normalizeUserRichTextInput({
        html: item.content,
        validationMode: "ranking_item",
    });
    if (!result.success) throw httpErrors.badRequest(result.reason);
    return {
        content: result.content.html,
        contentPlainText: result.content.plainText,
    };
}

/** Rich-text parsing and local language detection do not belong under write locks. */
export async function normalizeQvItemUpdate(
    update: ItemUpdate,
): Promise<NormalizedQvItemUpdate> {
    const changes: NormalizedItemChange[] = [];
    for (const change of update.changes) {
        if (change.action === "delete") changes.push(change);
        else {
            const document = parseQvItemDocument(change.content);
            const content = nativeRankingItemContent({
                document,
                sourceLanguageMetadata: await resolveContentLanguageMetadata({
                    text: document.contentPlainText,
                    googleCloudCredentials: undefined,
                    useGoogleLanguageDetection: false,
                }),
            });
            changes.push({ ...change, content });
        }
    }
    return { ...update, changes };
}

function reject(changeFailure: Failure["changeFailure"]): Failure {
    return {
        success: false,
        reason: "qv_statement_change_rejected",
        changeFailure,
    };
}

async function loadItems({
    db,
    conversationId,
    changes,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    changes: NormalizedItemChange[];
}) {
    const editedSlugs = changes.flatMap((change) =>
        change.action === "edit" ? [change.slugId] : [],
    );
    const checkWording = changes.some((change) => change.action !== "delete");
    return await db
        .select({
            id: rankingItemTable.id,
            slugId: rankingItemTable.slugId,
            sourceVersion: rankingItemContentTable.publicId,
            originKind: rankingItemContentTable.originKind,
            ...(checkWording && {
                plainText: rankingItemContentTable.contentPlainText,
            }),
            content: sql<
                string | null
            >`case when ${inArray(rankingItemTable.slugId, editedSlugs)} then ${rankingItemContentTable.content} end`,
            position: rankingItemTable.position,
        })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .innerJoin(
            rankingItemContentTable,
            eq(rankingItemContentTable.id, rankingItemTable.currentContentId),
        )
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                currentRankingItemSourceCondition(),
            ),
        )
        .orderBy(asc(rankingItemTable.position), asc(rankingItemTable.id));
}

export async function fetchQvItems({
    db,
    conversationId,
    configId,
    isClosed,
    canEdit,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    configId: number;
    isClosed: boolean;
    canEdit: boolean;
}): Promise<QvItemList> {
    // One statement gives the revision and its contents the same MVCC snapshot.
    const rows = await db
        .select({
            revision: qvConfigTable.statementSetRevision,
            itemsLockedAt: qvConfigTable.statementsLockedAt,
            slugId: rankingItemTable.slugId,
            sourceVersion: rankingItemContentTable.publicId,
            content: rankingItemContentTable.content,
        })
        .from(qvConfigTable)
        .leftJoin(
            rankingItemTable,
            and(
                eq(rankingItemTable.conversationId, conversationId),
                isNotNull(rankingItemTable.currentContentId),
            ),
        )
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .leftJoin(
            rankingItemContentTable,
            and(
                eq(
                    rankingItemContentTable.id,
                    rankingItemTable.currentContentId,
                ),
                currentRankingItemSourceCondition(),
            ),
        )
        .where(eq(qvConfigTable.id, configId))
        .orderBy(asc(rankingItemTable.position), asc(rankingItemTable.id));
    const row = rows.at(0);
    if (row === undefined)
        throw new Error("Missing QV statement configuration");
    return {
        revision: row.revision,
        editing: !canEdit
            ? { allowed: false, reason: "not_allowed" }
            : isClosed
              ? { allowed: false, reason: "closed" }
              : row.itemsLockedAt !== null
                ? { allowed: false, reason: "participation_started" }
                : { allowed: true },
        items: rows.flatMap(({ slugId, sourceVersion, content }) =>
            sourceVersion === null || slugId === null
                ? []
                : [
                      {
                          slugId,
                          sourceVersion,
                          content: requireRankingItemDocument(content),
                      },
                  ],
        ),
    };
}

/** Writes hold conversation UPDATE before config UPDATE; unlocked preflights must be repeated under those locks. */
export async function prepareQvItemUpdate({
    db,
    conversationId,
    configId,
    isClosed,
    update,
    lockConfig,
}: {
    conversationId: number;
    configId: number;
    isClosed: boolean;
    update: NormalizedQvItemUpdate;
} & (
    | { db: PostgresTransaction; lockConfig: true }
    | { db: PostgresJsDatabase; lockConfig: false }
)): Promise<
    | Failure
    | {
          success: true;
          changes: PreparedChange[];
          positions: { id: number; position: number }[];
          itemCount: number;
          revision: number;
      }
> {
    if (isClosed) return reject("closed");
    const configQuery = db
        .select()
        .from(qvConfigTable)
        .where(eq(qvConfigTable.id, configId));
    const configs = await (lockConfig
        ? configQuery.for("update")
        : configQuery);
    const config = configs.at(0);
    if (config === undefined) return reject("not_found");
    if (config.statementsLockedAt !== null)
        return reject("participation_started");
    if (config.statementSetRevision !== update.expectedRevision)
        return reject("version_conflict");
    const items = await loadItems({
        db,
        conversationId,
        changes: update.changes,
    });
    const bySlug = new Map(items.map((item) => [item.slugId, item]));
    const seen = new Set<string>();
    const changes: PreparedChange[] = [];
    for (const change of update.changes) {
        if (change.action === "add") {
            changes.push({
                action: "add",
                content: change.content,
            });
            continue;
        }
        if (seen.has(change.slugId)) return reject("invalid_changes");
        seen.add(change.slugId);
        const item = bySlug.get(change.slugId);
        if (item === undefined) return reject("not_found");
        if (item.sourceVersion !== change.sourceVersion)
            return reject("version_conflict");
        if (change.action === "delete") {
            changes.push({ action: "delete", id: item.id });
            bySlug.delete(change.slugId);
        } else if (
            requireRankingItemDocument(item.content) !==
            change.content.document.content
        ) {
            changes.push({
                action: "edit",
                id: item.id,
                slugId: item.slugId,
                content: change.content,
                originKind: item.originKind === null ? null : "adaptation",
            });
        }
    }
    const resultingCount =
        bySlug.size +
        changes.filter((change) => change.action === "add").length;
    if (resultingCount === 0) return reject("invalid_changes");
    const wording = changes.flatMap((change, index) =>
        change.action === "delete"
            ? []
            : [{ index, plainText: change.content.document.contentPlainText }],
    );
    if (wording.length) {
        const replaced = new Set(
            changes.flatMap((change) =>
                change.action === "edit" ? [change.id] : [],
            ),
        );
        const existingOpinions = [...bySlug.values()]
            .filter((item) => !replaced.has(item.id))
            .map((item) => requireRankingItemDocument(item.plainText ?? null));
        if (
            getDuplicateSeedOpinionIndexes({
                opinions: wording,
                existingOpinions,
            }).length
        )
            return reject("invalid_changes");
    }
    const positions: { id: number; position: number }[] = [];
    const order = update.order ?? [...bySlug.keys()];
    for (const [position, slug] of order.entries()) {
        const item = bySlug.get(slug);
        if (item === undefined) return reject("invalid_changes");
        bySlug.delete(slug);
        if (item.position !== position)
            positions.push({ id: item.id, position });
    }
    if (bySlug.size > 0) return reject("invalid_changes");
    return {
        success: true,
        changes,
        positions,
        itemCount: resultingCount,
        revision: config.statementSetRevision,
    };
}

export async function applyQvItemUpdate({
    db,
    prepared,
    conversation,
    configId,
    userId,
    now,
    resolveLanguageMetadata,
    useGoogleLanguageDetection,
}: {
    db: PostgresTransaction;
    prepared: Extract<
        Awaited<ReturnType<typeof prepareQvItemUpdate>>,
        { success: true }
    >;
    conversation: { id: number; slugId: string; contentId: number };
    configId: number;
    userId: string;
    now: Date;
    resolveLanguageMetadata: ContentLanguageMetadataResolver;
    useGoogleLanguageDetection: boolean;
}): Promise<RankingItemContentSource[]> {
    const sources: RankingItemContentSource[] = [];
    if (prepared.changes.length === 0 && prepared.positions.length === 0)
        return sources;
    if (prepared.changes.some((change) => change.action === "delete"))
        await queueSourceInvalidationEvent(db);
    const additions: NormalizedRankingItemContent[] = [];
    for (const change of prepared.changes) {
        if (change.action === "delete") {
            await db
                .update(rankingItemTable)
                .set({ currentContentId: null, deletedAt: now, updatedAt: now })
                .where(eq(rankingItemTable.id, change.id));
            continue;
        }
        const normalizedContent = {
            ...change.content,
            sourceLanguageMetadata: useGoogleLanguageDetection
                ? await resolveLanguageMetadata({
                      text: change.content.document.contentPlainText,
                      useGoogleLanguageDetection,
                  })
                : change.content.sourceLanguageMetadata,
        };
        if (change.action === "add") {
            additions.push(normalizedContent);
        } else {
            const contents = await db
                .insert(rankingItemContentTable)
                .values({
                    rankingItemId: change.id,
                    conversationContentId: conversation.contentId,
                    ...rankingItemVersionValues(normalizedContent),
                    originKind: change.originKind,
                    createdAt: now,
                })
                .returning({
                    id: rankingItemContentTable.id,
                    publicId: rankingItemContentTable.publicId,
                });
            const content = contents.at(0);
            if (content === undefined)
                throw new Error("Item content insertion returned no row");
            await db
                .update(rankingItemTable)
                .set({ currentContentId: content.id, updatedAt: now })
                .where(eq(rankingItemTable.id, change.id));
            sources.push({
                conversationId: conversation.id,
                conversationSlugId: conversation.slugId,
                itemSlugId: change.slugId,
                contentId: content.id,
                publicId: content.publicId,
                content: change.content.document.content,
                ...normalizedContent.sourceLanguageMetadata,
            });
        }
    }
    const firstNewPosition = prepared.itemCount - additions.length;
    const added = await createRankingItems({
        tx: db,
        conversationId: conversation.id,
        conversationSlugId: conversation.slugId,
        conversationContentId: conversation.contentId,
        authorId: userId,
        isSeed: true,
        items: additions.map((normalizedContent, index) => ({
            normalizedContent,
            position: firstNewPosition + index,
        })),
    });
    for (const item of added) sources.push(item.contentSource);
    // Drizzle has no per-row assignment builder. Bound each CASE and its bind
    // parameters, and keep all batches under the same item-set lock.
    const reorderBatchSize = 500;
    for (
        let offset = 0;
        offset < prepared.positions.length;
        offset += reorderBatchSize
    ) {
        const batch = prepared.positions.slice(
            offset,
            offset + reorderBatchSize,
        );
        const assignments = batch.map(
            ({ id, position }) => sql`when ${id} then ${position}::integer`,
        );
        await db
            .update(rankingItemTable)
            .set({
                position: sql`case ${rankingItemTable.id} ${sql.join(assignments, sql` `)} end`,
            })
            .where(
                and(
                    eq(rankingItemTable.conversationId, conversation.id),
                    inArray(
                        rankingItemTable.id,
                        batch.map(({ id }) => id),
                    ),
                ),
            );
    }
    await db
        .update(qvConfigTable)
        .set({
            statementSetRevision: prepared.revision + 1,
            itemCount: prepared.itemCount,
        })
        .where(eq(qvConfigTable.id, configId));
    return sources;
}
