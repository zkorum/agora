import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { inArray } from "drizzle-orm";
import { encode } from "html-entities";
import type { z } from "zod";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { normalizePrioritizationItemHtml } from "@/shared/richTextHtml.js";
import { Dto } from "@/shared/types/dto.js";
import {
    maxDraftDocumentBytes,
    type DraftLinkedConversation,
    type StoredLinkedPrioritizingItem,
} from "./conversationDraftContent.js";
import { readLinkedGatheringFields } from "./gatheringEligibility.js";
import { eligibleMappingOpinions } from "./linkedMappingOpinions.js";

function contentHash(content: string) {
    return createHash("sha256").update(content).digest("base64url");
}

export function removeLinkedPrioritizingItems({
    selection,
    items,
    versions,
}: {
    selection: DraftLinkedConversation | undefined;
    items: StoredLinkedPrioritizingItem[] | undefined;
    versions: string[] | undefined;
}) {
    if (!versions) return { selection, items };
    const removed = new Set(versions);
    const keep = ({ sourceVersion }: { sourceVersion: string }) =>
        !removed.has(sourceVersion);
    const retained = items?.filter(keep);
    if (
        !selection ||
        !items ||
        !retained ||
        removed.size !== versions.length ||
        items.length - retained.length !== removed.size
    )
        throw httpErrors.conflict("Linked statement selection changed");
    const next =
        selection.sourceType === "polis"
            ? {
                  ...selection,
                  selectedOpinions: selection.selectedOpinions.filter(keep),
              }
            : {
                  ...selection,
                  selectedResponses: selection.selectedResponses?.filter(keep),
              };
    const pins =
        next.sourceType === "polis"
            ? next.selectedOpinions
            : next.selectedResponses;
    if (pins?.length !== retained.length)
        throw httpErrors.conflict("Linked statement selection changed");
    return { selection: next, items: retained };
}

export function linkedItemOriginKind(item: StoredLinkedPrioritizingItem) {
    return contentHash(item.content) === item.originalContentHash
        ? "copy"
        : "adaptation";
}

export function linkedPrioritizingItemForEdit(
    item: StoredLinkedPrioritizingItem,
): NonNullable<
    z.infer<typeof Dto.conversationDraft>["linkedPrioritizingItems"]
>[number] {
    return {
        sourceVersion: item.sourceVersion,
        content: item.content,
        originKind: linkedItemOriginKind(item),
    };
}

type Edits = NonNullable<
    z.infer<
        typeof Dto.saveConversationDraftRequest
    >["linkedPrioritizingItemEdits"]
>;

export function prepareLinkedPrioritizingItemEdits(edits: Edits | undefined) {
    const byVersion = new Map<string, string>();
    for (const { sourceVersion, content: edited } of edits ?? []) {
        if (byVersion.has(sourceVersion))
            throw httpErrors.badRequest("Duplicate linked item edit");
        const content = normalizePrioritizationItemHtml(edited);
        if (
            !Dto.draftLinkedPrioritizingItemEdit.shape.content.safeParse(
                content,
            ).success
        )
            throw httpErrors.badRequest(
                "Linked item edit exceeds its HTML byte limit",
            );
        byVersion.set(sourceVersion, content);
    }
    return byVersion;
}

export function applyLinkedPrioritizingItemEdits({
    items,
    edits,
}: {
    items: StoredLinkedPrioritizingItem[] | undefined;
    edits: ReadonlyMap<string, string>;
}) {
    if (!edits.size) return items;
    let applied = 0;
    const updated = items?.map((item) => {
        const content = edits.get(item.sourceVersion);
        if (content === undefined) return item;
        applied++;
        return { ...item, content };
    });
    if (applied !== edits.size)
        throw httpErrors.conflict(
            "The edited item is not in the draft selection",
        );
    return updated;
}

async function readSourceDocuments({
    tx,
    conversationId,
    sourceType,
    versions,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    sourceType: DraftLinkedConversation["sourceType"];
    versions: string[];
}) {
    if (sourceType === "polis") {
        const eligible = eligibleMappingOpinions({ tx, conversationId });
        const rows = await tx
            .select({
                version: eligible.sourceVersion,
                content: eligible.content,
            })
            .from(eligible)
            .where(inArray(eligible.sourceVersion, versions));
        return new Map(rows.map((row) => [row.version, row.content]));
    }
    const byVersion = await readLinkedGatheringFields({
        db: tx,
        conversationId,
        versions,
    });
    const documents = new Map<string, string>();
    for (const [version, fields] of byVersion) {
        documents.set(
            version,
            fields
                .map((field) => {
                    const value = encode(field.value).replace(
                        /\r\n?|\n/g,
                        "<br>",
                    );
                    return `<p><strong>${encode(field.label)}</strong></p><p>${value}</p>`;
                })
                .join(""),
        );
    }
    return documents;
}

export async function materializeLinkedPrioritizingItems({
    tx,
    conversationId,
    sourceType,
    pins,
    previous,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    sourceType: DraftLinkedConversation["sourceType"];
    pins: readonly { sourceVersion: string }[];
    previous: StoredLinkedPrioritizingItem[];
}) {
    const existing = new Map(
        previous.map((item) => [item.sourceVersion, item]),
    );
    const items: StoredLinkedPrioritizingItem[] = [];
    let bytes = 0;
    // Bound source text fetched before enforcing the existing combined draft budget.
    for (let offset = 0; offset < pins.length; offset += 64) {
        const batch = pins.slice(offset, offset + 64);
        const missing = batch
            .map((pin) => pin.sourceVersion)
            .filter((id) => !existing.has(id));
        const originals =
            missing.length === 0
                ? new Map<string, string>()
                : await readSourceDocuments({
                      tx,
                      conversationId,
                      sourceType,
                      versions: missing,
                  });
        for (const { sourceVersion } of batch) {
            let item = existing.get(sourceVersion);
            if (item === undefined) {
                const original = originals.get(sourceVersion);
                if (original === undefined)
                    throw httpErrors.conflict(
                        "The selected source version is no longer available",
                    );
                const content = normalizePrioritizationItemHtml(original);
                item = {
                    sourceVersion,
                    content,
                    originalContentHash: contentHash(content),
                };
            }
            bytes += Buffer.byteLength(item.content);
            if (bytes > maxDraftDocumentBytes)
                throw httpErrors.badRequest(
                    "Draft content exceeds storage limit",
                );
            items.push(item);
        }
    }
    return items;
}
