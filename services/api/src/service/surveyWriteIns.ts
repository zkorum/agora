import { httpErrors } from "@fastify/sensible";
import type { SurveyAnswerSubmission } from "@/shared/types/zod.js";

export function surveyWriteIns({
    answer,
    enabled,
    previous,
}: {
    answer: SurveyAnswerSubmission | null;
    enabled: string[];
    previous: Record<string, string> | null | undefined;
}): Record<string, string> | undefined {
    if (!answer) return undefined;
    const allowed = new Set(enabled);
    const selected = new Set(answer.optionSlugIds);
    // Older clients omit the field. An explicit empty map clears the text.
    const entries = Object.entries(answer.optionTextValues ?? previous ?? {})
        .filter(([id]) => {
            if (allowed.has(id) && selected.has(id)) return true;
            if (answer.optionTextValues !== undefined)
                throw httpErrors.badRequest("Invalid survey write-in");
            return false;
        })
        .map(([id, text]): [string, string] => [id, text.trim()])
        .filter(([, text]) => text.length > 0);
    return entries.length ? Object.fromEntries(entries) : undefined;
}
