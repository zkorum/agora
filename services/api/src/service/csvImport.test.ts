import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { z } from "zod";
import {
    parseImportCsvFiles,
    validateIndividualCsvFiles,
} from "./csvImport.js";

const examples = new URL(
    "../../../shared/tests/polis-votes.json",
    import.meta.url,
);
const cases = z
    .array(
        z.object({
            row: z.string(),
            valid: z.boolean(),
            important: z.boolean().optional(),
        }),
    )
    .parse(JSON.parse(readFileSync(examples, "utf8")));
const header = "timestamp,datetime,comment-id,voter-id,vote";

it.each(cases)(
    "agrees with the import worker on '$row'",
    async ({ row, valid, important }) => {
        const votesFile = `${header}${important ? ",important" : ""}\n${row}\n`;
        const files = {
            votesFile,
            summaryFile:
                "topic,Topic\nvoters,1\nvoters-in-conv,1\ncommenters,1\ncomments,1\ngroups,0",
            commentsFile:
                "timestamp,datetime,comment-id,author-id,agrees,disagrees,moderated,comment-body\n1,today,9,0,1,0,0,'=text",
        };
        const preview = await validateIndividualCsvFiles({
            files: { votesFile },
        });
        if (valid) {
            expect(preview).toEqual({ votesFile: { isValid: true } });
            expect(await parseImportCsvFiles(files)).toEqual(files);
        } else {
            expect(preview.votesFile?.isValid).toBe(false);
            expect(preview.votesFile?.error).toContain("Row 2");
            await expect(parseImportCsvFiles(files)).rejects.toMatchObject({
                statusCode: 400,
            });
        }
    },
);

it("stops after the tenth vote error", async () => {
    const votesFile = `${header}\n${"123,today,9,3,\n".repeat(11)}`;
    const result = await validateIndividualCsvFiles({ files: { votesFile } });
    expect(result.votesFile?.error?.match(/Row \d+:/gu)).toHaveLength(10);
});
