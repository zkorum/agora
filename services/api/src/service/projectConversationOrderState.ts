import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import {
    conversationDraftTable as draft,
    conversationTable,
    projectConversationOrderTable,
} from "@/shared-backend/schema.js";
import { activeDraft } from "./draftManagementAccess.js";

const planned = alias(draft, "planned_source");
const started = alias(conversationTable, "published_source");

type ActivityReference = z.infer<
    typeof Dto.saveProjectConversationOrderRequest
>["activities"][number];

export function activityKey(activity: ActivityReference) {
    return activity.kind === "draft"
        ? `draft:${activity.draftSlugId}`
        : `published:${activity.conversationSlugId}`;
}

export function activityReference(key: string): ActivityReference {
    if (key.startsWith("draft:"))
        return { kind: "draft", draftSlugId: key.slice("draft:".length) };
    if (key.startsWith("published:"))
        return {
            kind: "published",
            conversationSlugId: key.slice("published:".length),
        };
    throw new Error("Invalid project activity key");
}

export async function readOrderedDrafts({
    db,
    projectId,
    slugIds,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    slugIds?: string[];
}) {
    if (slugIds?.length === 0) return [];
    // Project only card fields and source references, never the draft document.
    const rows = await db
        .select({
            draftSlugId: draft.slugId,
            conversationType: draft.conversationType,
            title: sql<string | null>`${draft.content}->>'conversationTitle'`,
            prioritizationType: sql<
                string | null
            >`${draft.content}->>'prioritizationType'`,
            comparisonMethod: sql<
                string | null
            >`${draft.content}->>'comparisonMethod'`,
            sourceDraftSlugId: planned.slugId,
            sourceConversationSlugId: sql<
                string | null
            >`coalesce(${draft.content} #>> '{linkedConversation,sourceConversationSlugId}', ${started.slugId})`,
        })
        .from(draft)
        .leftJoin(
            planned,
            and(
                eq(planned.projectId, draft.projectId),
                isNull(planned.deletedAt),
                eq(planned.slugId, sql`${draft.content}->>'sourceDraftSlugId'`),
            ),
        )
        .leftJoin(started, eq(started.id, planned.publishedConversationId))
        .where(
            and(
                eq(draft.projectId, projectId),
                activeDraft,
                slugIds && inArray(draft.slugId, slugIds),
            ),
        );
    return rows.map(
        ({
            draftSlugId,
            title,
            conversationType,
            prioritizationType,
            comparisonMethod,
            sourceDraftSlugId,
            sourceConversationSlugId,
        }) => {
            const prioritizationMethod: "qv" | "pairwise" | "bws" | undefined =
                prioritizationType === "qv"
                    ? "qv"
                    : comparisonMethod === "pairwise" ||
                        comparisonMethod === "bws"
                      ? comparisonMethod
                      : undefined;
            return {
                card: {
                    draftSlugId,
                    title: title ?? "",
                    conversationType,
                    prioritizationMethod,
                },
                sourceDraftSlugId,
                sourceConversationSlugId,
            };
        },
    );
}

export async function readPublishedOrderRevision({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
}) {
    const orders = await db
        .select({ revision: projectConversationOrderTable.publishedRevision })
        .from(projectConversationOrderTable)
        .where(eq(projectConversationOrderTable.projectId, projectId));
    // A new project has no order row until its first activity.
    return orders.at(0)?.revision ?? 0;
}
