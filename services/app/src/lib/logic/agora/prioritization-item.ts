import { z } from "zod";

import {
  htmlToCountedText,
  normalizeRichTextInput,
} from "../../../../../shared/src/richText.js";
import { normalizePrioritizationItemHtml } from "../../../../../shared/src/richTextHtml.js";
import { MAX_LENGTH_USERNAME } from "../../../../../shared/src/shared.js";

export const prioritizationItemAuthorSchema = z.strictObject({
  username: z.string().trim().min(1).max(MAX_LENGTH_USERNAME),
  createdAt: z.iso.datetime().optional(),
});

export function parsePrioritizationItem(content: string) {
  return normalizeRichTextInput({ html: content, mode: "ranking_item" });
}

export function prioritizationItemText(content: string): string {
  return htmlToCountedText(normalizePrioritizationItemHtml(content));
}

/** The old mock editor collected literal text, not HTML. */
export function encodePlainText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r\n?|\n/g, "<br>");
}
