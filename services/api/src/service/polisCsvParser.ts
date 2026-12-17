import { pipeline } from "node:stream/promises";
import { setImmediate } from "node:timers/promises";
import {
    parse,
    type ParserHeaderTransformFunction,
    type ParserRow,
} from "fast-csv";
import { z } from "zod";

export const PolisSummaryCsvSchema = z
    .object({
        topic: z.string().min(1).max(140),
        url: z.url().optional().or(z.literal("")),
        views: z.coerce.number().int().min(0).optional(),
        voters: z.coerce.number().int().min(0),
        "voters-in-conv": z.coerce.number().int().min(0),
        commenters: z.coerce.number().int().min(0),
        comments: z.coerce.number().int().min(0),
        groups: z.coerce.number().int().min(0),
        "conversation-description": z.string().optional().or(z.literal("")),
    })
    .strict();

// Unlike Number(), the worker's integer parser rejects blank cells, hex and exponents.
const commentInteger = z
    .string()
    .regex(/^[+-]?\d+(?:\.0+)?$/u, "Expected a decimal integer")
    .pipe(z.coerce.number<string>().int());
const commentCount = commentInteger.pipe(z.number().nonnegative());

const commentCsvSchema = z.strictObject({
    timestamp: commentInteger,
    datetime: z.string(),
    "comment-id": commentInteger,
    // A retained seed statement may have no author. Zero is a real ID.
    "author-id": z.union([z.literal(""), commentInteger]),
    "author-name": z.string().optional(),
    agrees: commentCount,
    disagrees: commentCount,
    passes: commentCount.optional(),
    votes: commentCount.optional(),
    moderated: commentInteger.pipe(z.number().min(-1).max(1)),
    importance: commentCount.optional(),
    "comment-body": z.string(),
});

export const PolisVoteCsvSchema = z
    .object({
        timestamp: z.coerce.number().int(),
        datetime: z.string(),
        "comment-id": z.coerce.number().int(),
        "voter-id": z.coerce.number().int(),
        vote: z.coerce
            .number()
            .int()
            .refine((val) => val === -1 || val === 0 || val === 1, {
                message: "vote must be -1, 0, or 1",
            }),
        important: z.coerce.number().int().min(0).max(1).optional(),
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
