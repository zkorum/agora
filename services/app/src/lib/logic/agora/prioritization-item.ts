import {
  htmlToCountedText,
  normalizeRichTextInput,
} from "../../../../../shared/src/richText.js";
import { normalizePrioritizationItemHtml } from "../../../../../shared/src/richTextHtml.js";

export function parsePrioritizationItem(content: string) {
  return normalizeRichTextInput({ html: content, mode: "ranking_item" });
}

export function prioritizationItemText(content: string): string {
  return htmlToCountedText(normalizePrioritizationItemHtml(content));
}

/** Encode plain linked responses before rendering them as rich text. */
export function encodePlainText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r\n?|\n/g, "<br>");
}
