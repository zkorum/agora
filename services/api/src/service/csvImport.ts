import {
    parseSummaryCsv,
    validateCommentsCsv,
    validateVotesCsv,
} from "./polisCsvParser.js";
import { CSV_UPLOAD_FIELD_NAMES } from "@/shared-app-api/csvUpload.js";
import type { ValidateCsvResponse } from "@/shared/types/dto.js";
import { httpErrors } from "@fastify/sensible";
import { z } from "zod";

export const zodCsvFiles = z.strictObject({
    [CSV_UPLOAD_FIELD_NAMES.SUMMARY_FILE]: z.string(),
    [CSV_UPLOAD_FIELD_NAMES.COMMENTS_FILE]: z.string(),
    [CSV_UPLOAD_FIELD_NAMES.VOTES_FILE]: z.string(),
});

export type CsvFiles = z.infer<typeof zodCsvFiles>;

const validators = [
    { field: CSV_UPLOAD_FIELD_NAMES.SUMMARY_FILE, validate: parseSummaryCsv },
    {
        field: CSV_UPLOAD_FIELD_NAMES.COMMENTS_FILE,
        validate: validateCommentsCsv,
    },
    { field: CSV_UPLOAD_FIELD_NAMES.VOTES_FILE, validate: validateVotesCsv },
];

const importCsvFiles = zodCsvFiles
    .refine(async (files) => {
        try {
            for (const { field, validate } of validators) {
                await validate(files[field]);
            }
            return true;
        } catch {
            return false;
        }
    })
    .readonly()
    .brand<"ImportCsvFiles">();

export type ImportCsvFiles = z.output<typeof importCsvFiles>;

export async function parseImportCsvFiles(
    files: CsvFiles,
): Promise<ImportCsvFiles> {
    const parsed = await importCsvFiles.safeParseAsync(files);
    if (!parsed.success) throw httpErrors.badRequest("Invalid CSV files");
    return parsed.data;
}

export async function validateIndividualCsvFiles({
    files,
}: {
    files: Partial<CsvFiles>;
}): Promise<ValidateCsvResponse> {
    const result: ValidateCsvResponse = {};

    for (const { field, validate } of validators) {
        const content = files[field];
        if (content === undefined) continue;
        try {
            await validate(content);
            result[field] = { isValid: true };
        } catch (error) {
            result[field] = {
                isValid: false,
                error:
                    error instanceof Error
                        ? error.message
                        : `Failed to parse ${field.replace("File", "")} file`,
            };
        }
    }

    return result;
}
