/** **** WARNING: GENERATED FROM SHARED-APP-API DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
// Copyright ts-odd team
// Apache v2 License
// Extracted from: https://github.com/oddsdk/ts-odd/tree/f90bde37416d9986d1c0afed406182a95ce7c1d7
import linkifyHtml from "linkify-html";
import type { Opts } from "linkifyjs";

import {
    normalizeEmptyLines,
    sanitizeRichTextContent,
} from "../shared/richTextHtml.js";

function linkifyHtmlContent(htmlString: string): string {
    const opts: Opts = {
        attributes: {
            target: "_blank",
            rel: "noopener noreferrer nofollow",
        },
    };
    return linkifyHtml(htmlString, opts);
}

export function processUserGeneratedHtml(
    htmlString: string,
    enableLinks: boolean,
    mode: "input" | "output" = "output",
): string {
    htmlString = sanitizeRichTextContent({ htmlString, mode });

    htmlString = normalizeEmptyLines(htmlString);

    if (enableLinks) {
        htmlString = linkifyHtmlContent(htmlString);
    }

    return htmlString;
}
