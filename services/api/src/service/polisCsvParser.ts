import { pipeline } from "node:stream/promises";
import { setImmediate } from "node:timers/promises";
import {
    parse,
    type ParserHeaderTransformFunction,
    type ParserRow,
} from "fast-csv";
import { z } from "zod";
import { MAX_LENGTH_CONVERSATION_TITLE } from "@/shared/shared.js";

// CSV integers may have a zero fractional part. JavaScript's Number also
// accepts blanks, hex and exponents that the import worker rejects.
const csvInteger = z
    .string()
    .regex(/^[+-]?\d+(?:\.0+)?$/u, "Expected a decimal integer")
    .pipe(z.coerce.number<string>().int());
const csvCount = csvInteger.pipe(z.number().nonnegative());
const csvVote = csvInteger.pipe(z.literal([-1, 0, 1]));

export const PolisSummaryCsvSchema = z
    .object({
        topic: z.string().min(1).max(MAX_LENGTH_CONVERSATION_TITLE),
        url: z.httpUrl().max(2083).optional().or(z.literal("")),
        views: csvCount.optional(),
        voters: csvCount,
        "voters-in-conv": csvCount,
        commenters: csvCount,
        comments: csvCount,
        groups: csvCount,
        "conversation-description": z.string().optional().or(z.literal("")),
    })
    .strict();

const commentCsvSchema = z.strictObject({
    timestamp: csvInteger,
    datetime: z.string(),
    "comment-id": csvInteger,
    // A retained seed statement may have no author. Zero is a real ID.
    "author-id": z.union([z.literal(""), csvInteger]),
    "author-name": z.string().optional(),
    agrees: csvCount,
    disagrees: csvCount,
    passes: csvCount.optional(),
    votes: csvCount.optional(),
    moderated: csvVote,
    importance: csvCount.optional(),
    "comment-body": z.string(),
});

export const PolisVoteCsvSchema = z
    .object({
        timestamp: csvInteger,
        datetime: z.string(),
        "comment-id": csvInteger,
        "voter-id": csvInteger,
        vote: csvVote,
        important: csvInteger.pipe(z.literal([0, 1])).optional(),
    })
    .strict();

export type PolisSummaryCsv = z.infer<typeof PolisSummaryCsvSchema>;

const MAX_ERRORS = 10;
const CHUNK_SIZE = 64 * 1024;
const commentHeaders: ParserHeaderTransformFunction = (headers) =>
    headers.map((header) =>
        header === "comment_text" ? "comment-body" : header,
    );

// fast-csv materializes every row in each input chunk before emitting any.
// Yield between chunks so even a long unfinished record lets the timeout run.
async function* csvChunks(content: string) {
    for (let start = 0; start < content.length; start += CHUNK_SIZE) {
        yield content.slice(start, start + CHUNK_SIZE);
        await setImmediate();
    }
}

async function readCsv({
    content,
    file,
    onRow,
}: {
    content: string;
    file: "Summary" | "Comments" | "Votes";
    onRow: (row: ParserRow<string>) => boolean;
}): Promise<void> {
    const parser = parse<ParserRow<string>, ParserRow<string>>({
        headers: file === "Comments" ? commentHeaders : file === "Votes",
        trim: true,
    });
    const limitReached = new Error("CSV validation error limit reached");
    const timeoutError = new Error(
        `${file} CSV parsing timed out after 30 seconds` +
            (file === "Comments"
                ? ""
                : ". File may be too large or incorrectly formatted."),
    );
    const timeout = setTimeout(() => parser.destroy(timeoutError), 30_000);
    try {
        // Keep comment parse errors ahead of queued validation errors. Votes
        // must stop synchronously at the tenth invalid row, even in a batch
        // containing later column-count errors.
        if (file === "Comments") {
            await pipeline(
                csvChunks(content),
                parser,
                async (rows: AsyncIterable<ParserRow<string>>) => {
                    for await (const row of rows) {
                        if (!onRow(row)) throw limitReached;
                    }
                },
            );
        } else {
            parser.transform((row, done) => {
                done(onRow(row) ? null : limitReached);
            });
            await pipeline(csvChunks(content), parser.resume());
        }
    } catch (error) {
        if (error === limitReached) return;
        if (
            error === timeoutError ||
            file === "Comments" ||
            !(error instanceof Error)
        )
            throw error;
        throw new Error(
            `Failed to parse ${file.toLowerCase()} CSV: ${error.message}`,
        );
    } finally {
        clearTimeout(timeout);
    }
}

export async function parseSummaryCsv(
    content: string,
): Promise<PolisSummaryCsv> {
    const data: Record<string, string> = {};
    await readCsv({
        content,
        file: "Summary",
        onRow(row) {
            if (Array.isArray(row) && row.length >= 2) data[row[0]] = row[1];
            return true;
        },
    });
    return PolisSummaryCsvSchema.parse(data);
}

// The worker consumes the original CSV strings. Retain only validation errors.
async function validateRows({
    content,
    file,
}: {
    content: string;
    file: "Comments" | "Votes";
}): Promise<void> {
    const schema = file === "Comments" ? commentCsvSchema : PolisVoteCsvSchema;
    const errors: string[] = [];
    let rowNumber = 1;
    await readCsv({
        content,
        file,
        onRow(row) {
            rowNumber++;
            const result = schema.safeParse(row);
            if (!result.success) {
                errors.push(
                    `Row ${String(rowNumber)}: ${result.error.message}`,
                );
            }
            return errors.length < MAX_ERRORS;
        },
    });
    if (rowNumber === 1) throw new Error(`${file} CSV contains no data rows`);
    if (errors.length === 0) return;

    const columns = Object.keys(schema.shape).join(", ");
    const details = errors.join("\n");
    if (file === "Comments") {
        throw new Error(
            `Comments CSV validation failed (up to ${String(MAX_ERRORS)} errors):\n${details}\n\nRecognized columns: ${columns}. Agora exports use comment_text for comment-body.`,
        );
    }
    if (errors.length === MAX_ERRORS) {
        throw new Error(
            `Votes CSV validation failed (showing first ${String(MAX_ERRORS)} errors):\n${details}\n\nThis file may be the wrong type. Expected columns: ${columns}`,
        );
    }
    throw new Error(`Votes CSV validation failed:\n${details}`);
}

export function validateCommentsCsv(content: string): Promise<void> {
    return validateRows({ content, file: "Comments" });
}

export function validateVotesCsv(content: string): Promise<void> {
    return validateRows({ content, file: "Votes" });
}
