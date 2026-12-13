/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { zodLocalizedContentDisplayMode, zodLocalizedContentTranslationStatus } from "./zod.js";

export const readingTranslation = z.strictObject({
    sourceVersion: z.union([z.uuid(), z.string().regex(/^[a-f0-9]{64}$/)]),
    mode: zodLocalizedContentDisplayMode,
    status: zodLocalizedContentTranslationStatus,
    alternate: z.strictObject({
        title: z.string(),
        subtitle: z.string().optional(),
        bodyHtml: z.string().optional(),
        bodyPlainText: z.string().optional(),
    }).optional(),
});
