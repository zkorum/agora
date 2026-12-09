import { log } from "@/app.js";
import {
    htmlToCountedTextResult,
    normalizeRichTextInput,
    type NormalizedUserRichText,
} from "@/shared/richText.js";
import {
    type RichTextSizeValidationFailureReason,
    type RichTextValidationFailure,
    type RichTextValidationMode,
} from "@/shared/shared.js";

export type { NormalizedUserRichText };

export function htmlToCountedTextWithWarning({
    html,
    context,
}: {
    html: string;
    context: string;
}): string {
    const result = htmlToCountedTextResult(html);
    if (result.usedFallback) {
        log.warn(
            result.error,
            `[RichText] HTML-to-text conversion failed for ${context}; using best-effort text (HTML length: ${String(html.length)})`,
        );
    }
    return result.plainText;
}

interface NormalizeUserRichTextInputParams<
    TMode extends RichTextValidationMode,
> {
    html: string;
    validationMode: TMode;
}

interface NormalizeUserRichTextSuccess {
    success: true;
    content: NormalizedUserRichText;
}

export function normalizeUserRichTextInput(
    params: NormalizeUserRichTextInputParams<
        "opinion" | "ranking_item" | "conversation_email_update"
    >,
): NormalizeUserRichTextSuccess | RichTextValidationFailure;
export function normalizeUserRichTextInput(
    params: NormalizeUserRichTextInputParams<"survey">,
): NormalizeUserRichTextSuccess | RichTextValidationFailure<"html_too_long">;
export function normalizeUserRichTextInput(
    params: NormalizeUserRichTextInputParams<
        "conversation" | "survey" | "survey_option"
    >,
):
    | NormalizeUserRichTextSuccess
    | RichTextValidationFailure<RichTextSizeValidationFailureReason>;
export function normalizeUserRichTextInput({
    html,
    validationMode,
}: NormalizeUserRichTextInputParams<RichTextValidationMode>):
    | NormalizeUserRichTextSuccess
    | RichTextValidationFailure {
    return normalizeRichTextInput({
        html,
        mode: validationMode,
        toPlainText: (sanitized) =>
            htmlToCountedTextWithWarning({
                html: sanitized,
                context: validationMode,
            }),
    });
}
