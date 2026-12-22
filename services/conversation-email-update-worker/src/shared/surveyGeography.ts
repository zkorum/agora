/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { isPostgresText } from "./shared.js";

export const geographicLevel = z.enum([
    "region",
    "country",
    "subdivision",
    "district",
    "municipality",
]);
export const geographicLevels = geographicLevel.options;
export type GeographicLevel = z.infer<typeof geographicLevel>;
const areaCode = z.string().regex(/^[A-Za-z0-9._:-]{1,64}$/);
const edition = z.string().regex(/^[a-f0-9]{64}$/);
const assignment = z.strictObject({ code: areaCode, level: geographicLevel });
const assignments = z.array(assignment).max(500);
export const geographicOptionId = z
    .string()
    .regex(/^geo:(?:[A-Za-z0-9._:-]{1,64}|!)$/);
export const outsideGeographicId = "geo:!";
export const geographicCoverage = z
    .array(areaCode)
    .max(250)
    .refine((codes) =>
        codes.every((code, index) => !index || code > codes[index - 1]),
    );
export const surveyGeography = z.strictObject({
    edition,
    coverage: geographicCoverage,
    level: geographicLevel,
    resolved: assignments.optional(),
    overrides: assignments.optional(),
    outside: z.boolean(),
    outsideLabel: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .refine(isPostgresText)
        .optional(),
});
export type SurveyGeography = z.infer<typeof surveyGeography>;

export const geographicArea = z.strictObject({
    code: areaCode,
    name: z.string().trim().min(1).max(200),
    level: geographicLevel,
    ancestors: z.array(areaCode).max(4),
});
export type GeographicArea = z.infer<typeof geographicArea>;
export const geographyRequest = z.strictObject({
    edition: edition.optional(),
    coverage: geographicCoverage,
    level: geographicLevel.optional(),
    overrides: assignments.optional(),
    answers: surveyGeography.optional(),
    selected: areaCode.optional(),
    offset: z.int().nonnegative().optional(),
    search: z.string().trim().max(80).refine(isPostgresText).optional(),
});
export type GeographyRequest = z.infer<typeof geographyRequest>;
export const geographyResponse = z.strictObject({
    edition,
    coverage: z.array(geographicArea),
    levels: z.array(geographicLevel),
    areas: z.array(geographicArea),
    nextOffset: z.int().positive().optional(),
    defaultLevel: geographicLevel,
    mappings: z.array(
        z.strictObject({
            area: geographicArea,
            levels: z.array(geographicLevel),
            level: geographicLevel,
            adapted: z.boolean(),
        }),
    ),
    configuration: surveyGeography.optional(),
});
export type GeographyResponse = z.infer<typeof geographyResponse>;

export function geographicSearchText(value: string) {
    return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
}
