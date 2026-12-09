import { describe, expect, it } from "vitest";
import { mergePrioritizationItemContent } from "@/shared/prioritizationItemContent.js";
import { normalizeRichTextInput } from "@/shared/richText.js";

describe("prioritization item version content", () => {
    it("accepts a formatted title with many literal ampersands without inflating its HTML", () => {
        const merged = mergePrioritizationItemContent({
            title: `<p>${"&amp;".repeat(3_000)}</p>`,
            bodyHtml: "Details",
        });
        expect(
            normalizeRichTextInput({
                html: merged.content,
                mode: "ranking_item",
            }),
        ).toMatchObject({
            success: true,
            content: {
                plainText: `${"&".repeat(3_000)}\n\nDetails`,
            },
        });
    });
    it("keeps the emphasis and list structure of a rich title when making it a bold lead", () => {
        expect(
            mergePrioritizationItemContent({
                title: "<p>Improve <em>service</em></p><ol><li>Option</li></ol>",
                bodyHtml: "<div>Details</div>",
            }),
        ).toEqual({
            content:
                "<div><p><strong>Improve </strong><em><strong>service</strong></em></p><ol><li><strong>Option</strong></li></ol></div><div>Details</div>",
            contentPlainText: "Improve service\n\n1. Option\n\nDetails",
        });
    });

    it("keeps an encoded title separate from a description starting with bare text", () => {
        const document = mergePrioritizationItemContent({
            title: "A &lt; B",
            bodyHtml: "details",
        });
        expect(document.content).toContain("&lt;");
        expect(document.contentPlainText).toBe("A < B\ndetails");
    });

    it("preserves encoded literal text and treats an empty sanitized description as absent", () => {
        expect(
            mergePrioritizationItemContent({
                title: "<p>&lt;idea&gt; &amp; &#x202e;市</p>",
                bodyHtml: "<script>ignored</script><p><br></p>",
            }),
        ).toEqual({
            content: "<p>&lt;idea&gt; &amp; 市</p>",
            contentPlainText: "<idea> & 市",
        });
    });
});
