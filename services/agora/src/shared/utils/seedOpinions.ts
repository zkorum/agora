/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { htmlToCountedText, normalizeRichTextInput } from "../richText.js";
import { getDuplicateSeedOpinionIndexes } from "../seedOpinions.js";
import type { SeedOpinionValidationFailure } from "../types/dto.js";

export function validateSeedOpinionAdditions({
    opinions,
    existingOpinions,
    mode,
}: {
    opinions: readonly string[];
    existingOpinions: readonly string[];
    mode: "ranking_item" | "opinion";
}): SeedOpinionValidationFailure[] {
    if (opinions.length === 0) return [];
    const results = opinions.map((html) =>
        normalizeRichTextInput({ html, mode }),
    );
    const duplicateIndexes = new Set(
        getDuplicateSeedOpinionIndexes({
            opinions: results.flatMap((result, index) =>
                result.success
                    ? [{ index, plainText: result.content.plainText }]
                    : [],
            ),
            existingOpinions: existingOpinions.map(htmlToCountedText),
        }),
    );
    const failures: SeedOpinionValidationFailure[] = [];
    for (const [index, result] of results.entries()) {
        if (!result.success) {
            failures.push({
                index,
                reason: result.reason,
                count: result.count,
                limit: result.limit,
            });
        } else if (duplicateIndexes.has(index)) {
            failures.push({ index, reason: "duplicate" });
        }
    }
    return failures;
}
