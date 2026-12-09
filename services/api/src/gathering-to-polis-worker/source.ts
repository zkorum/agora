import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationDraftTable as drafts,
    conversationTable,
    gatheringToPolisGenerationTable as jobs,
    projectTable,
    gatheringConfigTable,
} from "@/shared-backend/schema.js";
import { htmlToCountedText } from "@/shared/richText.js";
import { splitDraftDocument } from "../service/conversationDraftContent.js";
import { managedLinkedSource } from "../service/draftManagementAccess.js";
import { currentGatheringVersionCount } from "../service/gatheringEligibility.js";
import { GenerationError } from "./protocol.js";
import type { GenerationLease } from "./lease.js";

export function authorizedGenerationDraft({
    db,
    lease,
    allowPrivate,
    versions,
}: {
    db: PostgresJsDatabase;
    lease: GenerationLease;
    allowPrivate: boolean;
    versions?: string[];
}) {
    const { sourceId, requestedBy, draftId, projectId } = lease.job;
    if (sourceId === null || requestedBy === null)
        throw new GenerationError("needs_refresh");
    return db
        .select({
            slug: conversationTable.slugId,
            sourceId: conversationTable.id,
            document: drafts.content,
            context: jobs.context,
        })
        .from(drafts)
        .innerJoin(jobs, and(eq(jobs.draftId, drafts.id), lease.owns))
        .innerJoin(projectTable, eq(projectTable.id, drafts.projectId))
        .innerJoin(
            conversationTable,
            eq(conversationTable.projectId, projectTable.id),
        )
        .innerJoin(
            gatheringConfigTable,
            eq(gatheringConfigTable.id, conversationTable.gatheringConfigId),
        )
        .where(
            and(
                eq(projectTable.id, projectId),
                allowPrivate
                    ? undefined
                    : eq(gatheringConfigTable.responseVisibility, "everyone"),
                versions === undefined
                    ? undefined
                    : eq(
                          currentGatheringVersionCount({
                              db,
                              sourceId,
                              versions,
                          }),
                          versions.length,
                      ),
                managedLinkedSource({
                    db,
                    draftId,
                    userId: requestedBy,
                    sourceId,
                }),
            ),
        );
}

export function parseGenerationDraft(
    row:
        | Awaited<ReturnType<typeof authorizedGenerationDraft>>[number]
        | undefined,
) {
    if (!row) throw new GenerationError("needs_refresh");
    const { content, linkedConversation } = splitDraftDocument(row.document);
    if (
        linkedConversation?.sourceType !== "gathering" ||
        linkedConversation.sourceConversationSlugId !== row.slug ||
        !linkedConversation.selectedResponses
    )
        throw new GenerationError("needs_refresh");
    const manual =
        z.array(z.string()).optional().parse(content.seedOpinionList) ?? [];
    return {
        content,
        linkedConversation,
        pins: linkedConversation.selectedResponses,
        manual: manual.map(htmlToCountedText),
        sourceId: row.sourceId,
        context: row.context,
    };
}
