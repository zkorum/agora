/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { compile } from "html-to-text";
import {
    normalizePrioritizationItemHtml,
    normalizeUserRichTextHtml,
} from "./richTextHtml.js";
import {
    getRichTextCharacterLimit,
    countPlainTextCharacters,
    hasVisiblePlainText,
    type RichTextValidationFailure,
    type RichTextValidationMode,
    type RichTextValidationSuccess,
    validateRichTextHtmlByteCount,
    validateRichTextInputWithPlainText,
} from "./shared.js";

type RichTextCharacterValidationMode = Exclude<
    RichTextValidationMode,
    "survey"
>;

function normalizePlainText(value: string): string {
    return value
        .replace(/\n{3,}/g, "\n\n")
        .replace(/(^|\n) (?=\d+\. )/g, "$1")
        .trim();
}

const convertHtmlToCountedTextPrimary = compile({
    // Authored HTML has its own byte budget. Historical and imported versions
    // must never acquire a partial plain-text representation at the library's 16 MiB cutoff.
    limits: { maxInputLength: Infinity },
    wordwrap: false,
    whitespaceCharacters: " \t\r\n\f\u200b\u00a0",
    selectors: [
        { selector: "a", options: { ignoreHref: true } },
        { selector: "img", format: "skip" },
        { selector: "ul", options: { itemPrefix: "- " } },
        { selector: "h1", options: { uppercase: false } },
        { selector: "h2", options: { uppercase: false } },
        { selector: "h3", options: { uppercase: false } },
        { selector: "h4", options: { uppercase: false } },
        { selector: "h5", options: { uppercase: false } },
        { selector: "h6", options: { uppercase: false } },
    ],
});

export function convertHtmlToCountedText(htmlString: string): string {
    return normalizePlainText(convertHtmlToCountedTextPrimary(htmlString));
}

function decodeBasicHtmlEntities(value: string): string {
    return value.replace(
        /&#(\d+);?|&#x([\da-f]+);?|&(amp|apos|gt|lt|nbsp|quot);/gi,
        (
            entity,
            decimal: string | undefined,
            hexadecimal: string | undefined,
            named: string | undefined,
        ) => {
            if (named !== undefined) {
                switch (named.toLowerCase()) {
                    case "amp":
                        return "&";
                    case "apos":
                        return "'";
                    case "gt":
                        return ">";
                    case "lt":
                        return "<";
                    case "nbsp":
                        return "\u00a0";
                    case "quot":
                        return '"';
                }
            }

            const codePoint = Number.parseInt(
                decimal ?? hexadecimal ?? "",
                decimal === undefined ? 16 : 10,
            );
            if (
                !Number.isInteger(codePoint) ||
                codePoint < 0 ||
                codePoint > 0x10ffff ||
                (codePoint >= 0xd800 && codePoint <= 0xdfff)
            ) {
                return entity;
            }
            return String.fromCodePoint(codePoint);
        },
    );
}

export function convertHtmlToCountedTextFallback(htmlString: string): string {
    const textWithNewlines = htmlString
        .replace(/<\/(?:p|li|div|h[1-6])>/gi, "\n")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]*>/g, "")
        .replace(/<[^>]*$/, "");
    return normalizePlainText(decodeBasicHtmlEntities(textWithNewlines));
}

export type HtmlToCountedTextResult =
    | {
          usedFallback: false;
          plainText: string;
      }
    | {
          usedFallback: true;
          plainText: string;
          error: unknown;
      };

export function convertHtmlToCountedTextWithFallback({
    htmlString,
    primaryConverter,
}: {
    htmlString: string;
    primaryConverter: (value: string) => string;
}): HtmlToCountedTextResult {
    try {
        return {
            usedFallback: false,
            plainText: primaryConverter(htmlString),
        };
    } catch (error: unknown) {
        return {
            usedFallback: true,
            plainText: convertHtmlToCountedTextFallback(htmlString),
            error,
        };
    }
}

export function htmlToCountedTextResult(
    htmlString: string,
): HtmlToCountedTextResult {
    return convertHtmlToCountedTextWithFallback({
        htmlString,
        primaryConverter: convertHtmlToCountedText,
    });
}

export function htmlToCountedText(htmlString: string): string {
    return htmlToCountedTextResult(htmlString).plainText;
}

export interface NormalizedUserRichText {
    html: string;
    plainText: string;
}

/** Bound raw HTML before parsing, then validate exactly the sanitized value to be stored. */
export function normalizeRichTextInput({
    html,
    mode,
    toPlainText = htmlToCountedText,
}: {
    html: string;
    mode: RichTextValidationMode;
    toPlainText?: (html: string) => string;
}):
    | { success: true; content: NormalizedUserRichText }
    | RichTextValidationFailure {
    const size = validateRichTextHtmlByteCount({ htmlString: html, mode });
    if (!size.success) return size;
    const sanitized =
        mode === "ranking_item"
            ? normalizePrioritizationItemHtml(html)
            : normalizeUserRichTextHtml(html);
    // List numbering and bullets belong in the plain-text projection but do not
    // make an otherwise empty item a proposal. Check the authored text first.
    const emptyListDocument =
        mode === "ranking_item" &&
        sanitized.includes("<li>") &&
        !hasVisiblePlainText(convertHtmlToCountedTextFallback(sanitized));
    const plainText = emptyListDocument ? "" : toPlainText(sanitized);
    const validation = validateRichTextInputWithPlainText({
        htmlString: sanitized,
        plainText,
        mode,
    });
    return validation.success
        ? { success: true, content: { html: sanitized, plainText } }
        : validation;
}

export function countHtmlPlainTextCharacters(htmlString: string): {
    characterCount: number;
} {
    return countPlainTextCharacters(htmlToCountedText(htmlString));
}

export function validateHtmlStringCharacterCountWithLimit({
    htmlString,
    maxCharacterCount,
}: {
    htmlString: string;
    maxCharacterCount: number;
}): { isValid: boolean; characterCount: number } {
    const { characterCount } = countHtmlPlainTextCharacters(htmlString);
    return {
        isValid: characterCount <= maxCharacterCount,
        characterCount,
    };
}

export function validateHtmlStringCharacterCount(
    htmlString: string,
    mode: RichTextCharacterValidationMode,
): { isValid: boolean; characterCount: number } {
    const characterLimit = getRichTextCharacterLimit(mode);
    return validateHtmlStringCharacterCountWithLimit({
        htmlString,
        maxCharacterCount: characterLimit,
    });
}

export function validateRichTextInput({
    htmlString,
    mode,
}: {
    htmlString: string;
    mode: RichTextValidationMode;
}): RichTextValidationSuccess | RichTextValidationFailure {
    const htmlValidation = validateRichTextHtmlByteCount({ htmlString, mode });
    if (!htmlValidation.success) return htmlValidation;

    const plainText = htmlToCountedText(htmlString);
    return validateRichTextInputWithPlainText({ htmlString, plainText, mode });
}
