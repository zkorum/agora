import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { encode } from "html-entities";
import type { z } from "zod";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { MAX_LENGTH_OPINION } from "@/shared/shared.js";
import type { Dto } from "@/shared/types/dto.js";
import { maxDraftDocumentBytes } from "./conversationDraftContent.js";
import { readLinkedGatheringFields } from "./gatheringEligibility.js";
import { normalizeUserRichTextInput } from "./richText.js";

type Suggestion = z.infer<typeof Dto.draftMappingSuggestion>;

export function prepareMappingSuggestionReviews(
    reviews: Suggestion[] | undefined,
) {
    const edits = new Map<string, Suggestion>();
    for (const review of reviews ?? []) {
        if (edits.has(review.suggestionId))
            throw httpErrors.badRequest("Duplicate suggestion review");
        const normalized = normalizeUserRichTextInput({
            html: review.content,
            validationMode: "opinion",
        });
        if (!normalized.success)
            throw httpErrors.badRequest("Invalid Mapping suggestion wording");
        edits.set(review.suggestionId, {
            ...review,
            content: normalized.content.html,
        });
    }
    return edits;
}

export function applyMappingSuggestionReviews({
    suggestions,
    reviews,
}: {
    suggestions: Suggestion[] | undefined;
    reviews: ReadonlyMap<string, Suggestion>;
}) {
    if (reviews.size === 0) return suggestions;
    let applied = 0;
    const result = suggestions?.map((suggestion) => {
        const review = reviews.get(suggestion.suggestionId);
        if (review === undefined) return suggestion;
        applied++;
        return review;
    });
    if (applied !== reviews.size)
        throw httpErrors.conflict(
            "The reviewed suggestion is no longer in this draft",
        );
    return result;
}

/** Local, extractive mock. Prefer a field mentioning the activity topic when the
 * combined answer is too long for one opinion. Never persist an author or an
 * individual response-to-suggestion mapping. */
export async function generateMockMappingSuggestions({
    tx,
    pins,
    conversationId,
    sourceTitle,
    targetTitle,
}: {
    tx: PostgresTransaction;
    pins: readonly { sourceVersion: string }[];
    conversationId: number;
    sourceTitle: string;
    targetTitle: string | undefined;
}) {
    const topics =
        `${sourceTitle} ${targetTitle ?? ""}`
            .toLowerCase()
            .match(/[\p{L}\p{N}]{3,}/gu) ?? [];
    const suggestions: Suggestion[] = [];
    let bytes = 0;
    for (let i = 0; i < pins.length; i += 64) {
        const versions = pins.slice(i, i + 64).map((pin) => pin.sourceVersion);
        const answers = await readLinkedGatheringFields({
            db: tx,
            conversationId,
            versions,
        });
        for (const version of versions) {
            const fields = answers.get(version);
            if (fields === undefined)
                throw httpErrors.conflict(
                    "Selected response answers unavailable",
                );
            const parts = fields
                .map((field) => field.value.trim())
                .filter(Boolean);
            if (!parts.length) continue;
            const text = parts.join(" — ");
            let excerpt = text;
            if (Array.from(text).length > MAX_LENGTH_OPINION) {
                const relevant =
                    fields
                        .find((field) => {
                            const wording =
                                `${field.label} ${field.value}`.toLowerCase();
                            return (
                                field.value.trim() &&
                                topics.some((topic) => wording.includes(topic))
                            );
                        })
                        ?.value.trim() ?? text;
                const characters = Array.from(relevant);
                excerpt =
                    characters.length > MAX_LENGTH_OPINION
                        ? characters.slice(0, MAX_LENGTH_OPINION - 1).join("") +
                          "…"
                        : relevant;
            }
            const content = encode(excerpt);
            bytes += Buffer.byteLength(content);
            if (bytes > maxDraftDocumentBytes)
                throw httpErrors.badRequest(
                    "Draft content exceeds storage limit",
                );
            suggestions.push({
                suggestionId: randomUUID(),
                content,
                accepted: false,
            });
        }
    }
    return suggestions;
}
