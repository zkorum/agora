/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
export const MAX_LENGTH_OPTION = 30;
export const MAX_LENGTH_TITLE = 150;
export const MAX_LENGTH_CONVERSATION_TITLE = 150;
export const MAX_LENGTH_BODY = 1000;
export const MAX_LENGTH_BODY_HTML = 3000; // Reserve extra space for HTML tags
export const MAX_LENGTH_CONVERSATION_BODY = 5000;
export const MAX_LENGTH_CONVERSATION_BODY_HTML = 30000;
export const LEGACY_MAX_LENGTH_CONVERSATION_BODY_HTML_OUTPUT = 60000;
export const MAX_LENGTH_OPINION = 350;
export const MAX_LENGTH_OPINION_HTML_OUTPUT = 3000; // Old value for database retro-compatibility of existing data
export const MAX_BYTES_RICH_TEXT_HTML = 16_384;
export const MAX_BYTES_CONVERSATION_BODY_HTML = 60_000;
export const MAX_LENGTH_CONVERSATION_EMAIL_UPDATE = 10_000;
export const MAX_BYTES_CONVERSATION_EMAIL_UPDATE_HTML = 16_384;
export const MAX_LENGTH_SURVEY_QUESTION = 500;
export const MAX_LENGTH_SURVEY_OPTION = 200;
export const MAX_LENGTH_SURVEY_OPTION_TEXT = 300;
export const MAX_BYTES_SURVEY_OPTION_TEXT = 16_384;
// Any legacy DB value must fit after escaping: '&' expands to '&amp;', plus <p></p>.
export const MAX_BYTES_SURVEY_OPTION_HTML =
    MAX_BYTES_SURVEY_OPTION_TEXT * 5 + 7;
export const PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD = 5;
export const MAX_LENGTH_NAME_CREATOR = 65;
export const MAX_LENGTH_DESCRIPTION_CREATOR = 280;
export const MAX_LENGTH_USERNAME = 20;
export const MIN_LENGTH_USERNAME = 2;
export const MAX_LENGTH_USER_REPORT_EXPLANATION = 260;

export const PEPPER_VERSION = 0;

export const MAX_CONVERSATION_LANGUAGE_DETECTION_BODY_CHARS = 1000;
export const MIN_CONVERSATION_LANGUAGE_DETECTION_CHARS = 2;

// Includes queueing and data ingestion; analysis runs after publication.
export const MAX_CONVERSATION_IMPORT_DURATION_MS = 3600000;

export function toUnionUndefined<T>(
    value: T | null | undefined,
): T | undefined {
    if (value === null || value === undefined) {
        return undefined;
    }
    return value;
}

interface CountHtmlPlainTextCharactersReturn {
    characterCount: number;
}

export type RichTextValidationMode =
    | "conversation"
    | "conversation_email_update"
    | "opinion"
    | "ranking_item"
    | "survey"
    | "survey_option";
export const richTextSizeValidationFailureReasons = [
    "plain_text_too_long",
    "html_too_long",
] as const;
export const richTextValidationFailureReasons = [
    "plain_text_empty",
    ...richTextSizeValidationFailureReasons,
] as const;
export type RichTextValidationFailureReason =
    (typeof richTextValidationFailureReasons)[number];
export type RichTextSizeValidationFailureReason =
    (typeof richTextSizeValidationFailureReasons)[number];

export interface RichTextValidationSuccess {
    success: true;
    plainText: string;
    characterCount: number;
}

export interface RichTextValidationFailure<
    TReason extends RichTextValidationFailureReason =
        RichTextValidationFailureReason,
> {
    success: false;
    reason: TReason;
    count: number;
    limit: number;
}

let graphemeSegmenter: Intl.Segmenter | undefined;

export function countPlainTextCharacters(
    plainText: string,
): CountHtmlPlainTextCharactersReturn {
    // Shared schemas are imported before frontend compatibility initialization.
    graphemeSegmenter ??= new Intl.Segmenter(undefined, {
        granularity: "grapheme",
    });
    let characterCount = 0;
    for (const _segment of graphemeSegmenter.segment(plainText)) {
        characterCount += 1;
    }

    return {
        characterCount,
    };
}

// PostgreSQL text and JSONB cannot represent NUL or unpaired UTF-16 surrogates.
export function isPostgresText(value: string): boolean {
    return !value.includes("\u0000") && !/[\uD800-\uDFFF]/u.test(value);
}

export function countUnicodeCodePoints(value: string): number {
    let count = 0;
    for (const _character of value) count += 1;
    return count;
}

export function countUtf8Bytes(value: string): number {
    return new TextEncoder().encode(value).length;
}

export function removeNonDisplayControlCharacters(value: string): string {
    let result = "";
    for (const character of value) {
        const codePoint = character.codePointAt(0);
        if (
            codePoint !== undefined &&
            (codePoint <= 0x08 ||
                (codePoint >= 0x0b && codePoint <= 0x0c) ||
                (codePoint >= 0x0e && codePoint <= 0x1f) ||
                (codePoint >= 0x7f && codePoint <= 0x9f) ||
                codePoint === 0x061c ||
                codePoint === 0x200e ||
                codePoint === 0x200f ||
                (codePoint >= 0x202a && codePoint <= 0x202e) ||
                (codePoint >= 0x2066 && codePoint <= 0x2069))
        ) {
            continue;
        }
        result += character;
    }
    return result;
}

export function hasVisiblePlainText(plainText: string): boolean {
    return (
        removeNonDisplayControlCharacters(plainText)
            .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
            .trim().length > 0
    );
}

const descriptionLimits = {
    characterLimit: MAX_LENGTH_CONVERSATION_BODY,
    htmlByteLimit: MAX_BYTES_CONVERSATION_BODY_HTML,
};
const richTextValidationLimits = {
    conversation: descriptionLimits,
    ranking_item: descriptionLimits,
    conversation_email_update: {
        characterLimit: MAX_LENGTH_CONVERSATION_EMAIL_UPDATE,
        htmlByteLimit: MAX_BYTES_CONVERSATION_EMAIL_UPDATE_HTML,
    },
    opinion: {
        characterLimit: MAX_LENGTH_OPINION,
        htmlByteLimit: MAX_BYTES_RICH_TEXT_HTML,
    },
    survey: {
        characterLimit: undefined,
        htmlByteLimit: MAX_BYTES_RICH_TEXT_HTML,
    },
    survey_option: {
        characterLimit: MAX_LENGTH_SURVEY_OPTION_TEXT,
        htmlByteLimit: MAX_BYTES_SURVEY_OPTION_HTML,
    },
} satisfies Record<
    RichTextValidationMode,
    { characterLimit: number | undefined; htmlByteLimit: number }
>;

export function getRichTextCharacterLimit(
    mode: Exclude<RichTextValidationMode, "survey">,
): number {
    return richTextValidationLimits[mode].characterLimit;
}

export function validateRichTextHtmlByteCount({
    htmlString,
    mode,
}: {
    htmlString: string;
    mode: RichTextValidationMode;
}): { success: true } | RichTextValidationFailure<"html_too_long"> {
    const { htmlByteLimit } = richTextValidationLimits[mode];
    const htmlByteCount = countUtf8Bytes(htmlString);
    if (htmlByteCount > htmlByteLimit) {
        return {
            success: false,
            reason: "html_too_long",
            count: htmlByteCount,
            limit: htmlByteLimit,
        };
    }

    return { success: true };
}

export function validateRichTextInputWithPlainText({
    htmlString,
    plainText,
    mode,
}: {
    htmlString: string;
    plainText: string;
    mode: RichTextValidationMode;
}): RichTextValidationSuccess | RichTextValidationFailure {
    const htmlValidation = validateRichTextHtmlByteCount({ htmlString, mode });
    if (!htmlValidation.success) {
        return htmlValidation;
    }

    const { characterLimit } = richTextValidationLimits[mode];
    if (
        (mode === "opinion" ||
            mode === "ranking_item" ||
            mode === "conversation_email_update") &&
        !hasVisiblePlainText(plainText)
    ) {
        return {
            success: false,
            reason: "plain_text_empty",
            count: 0,
            limit: 1,
        };
    }

    const { characterCount } = countPlainTextCharacters(plainText);

    const constrainedCharacterCount =
        mode === "conversation_email_update"
            ? Math.max(characterCount, countUnicodeCodePoints(plainText))
            : characterCount;
    if (
        characterLimit !== undefined &&
        constrainedCharacterCount > characterLimit
    ) {
        return {
            success: false,
            reason: "plain_text_too_long",
            count: constrainedCharacterCount,
            limit: characterLimit,
        };
    }

    return { success: true, plainText, characterCount };
}
