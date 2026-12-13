import {
    parseSummaryCsv,
    validateCommentsCsv,
    validateVotesCsv,
} from "./polisCsvParser.js";
import { CSV_UPLOAD_FIELD_NAMES } from "@/shared-app-api/csvUpload.js";
import type { ValidateCsvResponse } from "@/shared/types/dto.js";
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

// Imports fail before admission on the first invalid file, whereas the upload
// preview below reports each supplied file independently.
export async function validateImportCsvFiles(files: CsvFiles): Promise<void> {
    if (validators.some(({ field }) => files[field].trim().length === 0)) {
        throw new Error(
            "One or more CSV files are empty. Please ensure all files contain valid data.",
        );
    }
    try {
        for (const { field, validate } of validators) {
            await validate(files[field]);
        }
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unknown error";
        throw new Error(
            `CSV validation failed: ${message}. Please ensure your CSV files match the required format.`,
        );
    }
}

export async function validateIndividualCsvFiles({
    files,
}: {
    files: Partial<Record<string, string>>;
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
