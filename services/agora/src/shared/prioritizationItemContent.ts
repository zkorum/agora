/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { htmlToCountedText } from "./richText.js";
import { hasVisiblePlainText } from "./shared.js";
import {
    normalizeRichTextHtml,
    sanitizeRichTextContent,
} from "./richTextHtml.js";

export interface PrioritizationItemDocument {
    content: string;
    contentPlainText: string;
}

/** A live version is readable only after the coordinated item-version backfill. */
export function requireRankingItemDocument(content: string | null): string {
    if (content === null)
        throw new Error("Prioritization item version is missing its document");
    return content;
}

interface ItemFields {
    title: string;
    bodyHtml: string | null;
}

/** Historical/provider fields can contain legacy block markup. Never apply authoring limits here. */
export function mergePrioritizationItemContent({
    title: rawTitle,
    bodyHtml: rawBody,
}: ItemFields): PrioritizationItemDocument {
    const title = normalizeRichTextHtml({
        htmlString: rawTitle,
        mode: "output",
    });
    const bodyHtml =
        rawBody &&
        normalizeRichTextHtml({ htmlString: rawBody, mode: "output" });
    let content = title;
    const bodyText = bodyHtml && htmlToCountedText(bodyHtml);
    if (bodyHtml && bodyText && hasVisiblePlainText(bodyText)) {
        if (!hasVisiblePlainText(htmlToCountedText(title))) {
            return { content: bodyHtml, contentPlainText: bodyText };
        }
        // sanitize-html can emit one text chunk per entity. Coalesce adjacent
        // bold marks so repeated "&amp;" doesn't exhaust the stored HTML budget.
        const lead = sanitizeRichTextContent({
            htmlString: title,
            mode: "output",
            boldText: true,
        }).replaceAll("</strong><strong>", "");
        content = `<div>${lead}</div>${bodyHtml}`;
    }
    return { content, contentPlainText: htmlToCountedText(content) };
}
