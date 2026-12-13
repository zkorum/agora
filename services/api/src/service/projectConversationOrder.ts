import { httpErrors } from "@fastify/sensible";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { toUnionUndefined } from "@/shared/shared.js";
import type { Dto } from "@/shared/types/dto.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationDraftTable as origin,
    conversationLinkTable,
    conversationTable,
    projectConversationOrderTable,
    projectConversationPositionTable,
} from "@/shared-backend/schema.js";
import { resolveManagementProject } from "./managementLinks.js";
import {
    activityKey,
    readOrderedDrafts,
} from "./projectConversationOrderState.js";
import { readManagedProjectPresentation } from "./projectPage.js";

const sourceConversation = alias(
    conversationTable,
    "order_source_conversation",
);
const sourcePosition = alias(
    projectConversationPositionTable,
    "order_source_position",
);
const position = projectConversationPositionTable;
const order = projectConversationOrderTable;

export function readProjectOrderMembers({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
}) {
    return (
        db
            .select({
                conversationId: position.conversationId,
                conversationSlugId: conversationTable.slugId,
                publishedFromDraftSlugId: origin.slugId,
                sourceConversationSlugId: sourceConversation.slugId,
            })
            .from(position)
            .innerJoin(
                conversationTable,
                eq(conversationTable.id, position.conversationId),
            )
            // A transfer must not expose a draft address from the old project.
            .leftJoin(
                origin,
                and(
                    eq(origin.publishedConversationId, position.conversationId),
                    eq(origin.projectId, position.projectId),
                ),
            )
            .leftJoin(
                conversationLinkTable,
                eq(
                    conversationLinkTable.targetConversationId,
                    position.conversationId,
                ),
            )
            .leftJoin(
                sourcePosition,
                and(
                    eq(
                        sourcePosition.conversationId,
                        conversationLinkTable.sourceConversationId,
                    ),
                    eq(sourcePosition.projectId, position.projectId),
                    isNotNull(sourcePosition.position),
                ),
            )
            .leftJoin(
                sourceConversation,
                eq(sourceConversation.id, sourcePosition.conversationId),
            )
            .where(
                and(
                    eq(position.projectId, projectId),
                    isNotNull(position.position),
                ),
            )
            .orderBy(asc(position.position))
    );
}

interface RequestScope {
    db: PostgresJsDatabase;
    userId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
}
type OrderRequest = z.infer<typeof Dto.getProjectConversationOrderRequest>;
type OrderResponse = z.infer<typeof Dto.getProjectConversationOrderResponse>;
type ManagementProject = NonNullable<
    Awaited<ReturnType<typeof resolveManagementProject>>
>;
type OrderCard = OrderResponse["conversations"][number];

async function loadCards({
    db,
    project,
    displayLanguage,
}: Pick<RequestScope, "db" | "displayLanguage"> & {
    project: ManagementProject;
}) {
    const { projectId } = project;
    const [published, drafts] = await Promise.all([
        readProjectOrderMembers({ db, projectId }),
        readOrderedDrafts({ db, projectId }),
    ]);
    const { conversations } = await readManagedProjectPresentation({
        db,
        project,
        displayLanguage,
        conversationSlugIds: published.map(
            (member) => member.conversationSlugId,
        ),
    });
    // Both the row and any linked follow-ups need the same publication identity.
    const origins = new Map(
        published.map(({ conversationSlugId, publishedFromDraftSlugId }) => [
            conversationSlugId,
            toUnionUndefined(publishedFromDraftSlugId),
        ]),
    );
    function publishedReference(
        conversationSlugId: string,
    ): NonNullable<OrderCard["source"]> {
        return {
            kind: "published",
            conversationSlugId,
            publishedFromDraftSlugId: origins.get(conversationSlugId),
        };
    }
    const cards = new Map<string, OrderCard>();
    for (const { conversationSlugId, sourceConversationSlugId } of published) {
        const card = conversations.get(conversationSlugId);
        if (!card)
            throw new Error("Missing published activity in project order");
        const reference = publishedReference(conversationSlugId);
        cards.set(activityKey(reference), {
            ...reference,
            title: card.title,
            conversationType: card.conversationType,
            prioritizationMethod: card.prioritizationMethod,
            source: sourceConversationSlugId
                ? publishedReference(sourceConversationSlugId)
                : undefined,
        });
    }
    for (const {
        card,
        sourceConversationSlugId,
        sourceDraftSlugId,
    } of drafts) {
        const source: OrderCard["source"] = sourceConversationSlugId
            ? publishedReference(sourceConversationSlugId)
            : sourceDraftSlugId
              ? { kind: "draft", draftSlugId: sourceDraftSlugId }
              : undefined;
        const row: OrderCard = { ...card, kind: "draft", source };
        cards.set(activityKey(row), row);
    }
    // Missing, retired and cross-project sources are not members of this order.
    for (const card of cards.values()) {
        if (card.source && !cards.has(activityKey(card.source)))
            delete card.source;
    }
    return { cards, published };
}

function orderedCards({
    cards,
    keys,
}: {
    cards: Map<string, OrderCard>;
    keys: string[];
}) {
    if (cards.size !== keys.length || new Set(keys).size !== cards.size)
        throw httpErrors.badRequest("Order must contain each activity once");
    const placed = new Set<string>();
    return keys.map((key) => {
        const card = cards.get(key);
        if (!card)
            throw httpErrors.badRequest(
                "Order must contain each activity once",
            );
        if (card.source && !placed.has(activityKey(card.source)))
            throw httpErrors.badRequest(
                "A linked source must precede its follow-up",
            );
        placed.add(key);
        return card;
    });
}

export async function getProjectConversationOrder({
    db,
    userId,
    request,
    displayLanguage,
}: RequestScope & { request: OrderRequest }): Promise<OrderResponse> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const project = await resolveManagementProject({
                db: tx,
                userId,
                ...request,
            });
            if (!project?.canReadDrafts)
                throw httpErrors.notFound("Project not found");
            const { projectId } = project;
            const [orders, { cards }] = await Promise.all([
                tx
                    .select({
                        revision: order.managementRevision,
                        keys: order.activityOrder,
                    })
                    .from(order)
                    .where(eq(order.projectId, projectId)),
                loadCards({ db: tx, project, displayLanguage }),
            ]);
            const saved = orders.at(0);
            return {
                revision: saved?.revision ?? 0,
                conversations: orderedCards({ cards, keys: saved?.keys ?? [] }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function saveProjectConversationOrder({
    db,
    userId,
    displayLanguage,
    request: { projectManagementSlugId, expectedRevision, activities },
}: RequestScope & {
    request: z.infer<typeof Dto.saveProjectConversationOrderRequest>;
}): Promise<OrderResponse> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const initial = await resolveManagementProject({
            db: tx,
            userId,
            projectManagementSlugId,
        });
        if (!initial?.canReadDrafts)
            throw httpErrors.notFound("Project not found");
        const { projectId } = initial;
        await tx.insert(order).values({ projectId }).onConflictDoNothing();
        const locked = (
            await tx
                .select({
                    revision: order.managementRevision,
                    publishedRevision: order.publishedRevision,
                    keys: order.activityOrder,
                })
                .from(order)
                .where(eq(order.projectId, projectId))
                .for("no key update")
        ).at(0);
        // Check membership again after waiting for any concurrent order change.
        const project = await resolveManagementProject({
            db: tx,
            userId,
            projectManagementSlugId,
        });
        if (!locked || !project?.canReadDrafts)
            throw httpErrors.notFound("Project not found");
        if (locked.revision !== expectedRevision)
            throw httpErrors.conflict("Project activity order changed");

        const { cards, published } = await loadCards({
            db: tx,
            project,
            displayLanguage,
        });
        const keys = activities.map(activityKey);
        const conversations = orderedCards({ cards, keys });
        if (keys.every((key, index) => key === locked.keys[index]))
            return { revision: locked.revision, conversations };

        const publicIds = activities.flatMap((row) =>
            row.kind === "published" ? [row.conversationSlugId] : [],
        );
        const publicChanged = published.some(
            (row, index) => publicIds[index] !== row.conversationSlugId,
        );
        if (publicChanged) {
            const indices = new Map(publicIds.map((id, index) => [id, index]));
            const positions = Object.fromEntries(
                published.map(({ conversationId, conversationSlugId }) => [
                    conversationId,
                    indices.get(conversationSlugId),
                ]),
            );
            // Bind one map rather than a parameter per published activity.
            const nextPosition = sql<number>`(${JSON.stringify(positions)}::text::jsonb ->> ${position.conversationId}::text)::integer`;
            await tx
                .update(position)
                .set({ position: nextPosition })
                .where(
                    and(
                        eq(position.projectId, projectId),
                        isNotNull(position.position),
                        sql`${position.position} IS DISTINCT FROM ${nextPosition}`,
                    ),
                );
        }
        const revision = locked.revision + 1;
        await tx
            .update(order)
            .set({
                activityOrder: keys,
                managementRevision: revision,
                publishedRevision:
                    locked.publishedRevision + (publicChanged ? 1 : 0),
            })
            .where(eq(order.projectId, projectId));
        return { revision, conversations };
    });
}
