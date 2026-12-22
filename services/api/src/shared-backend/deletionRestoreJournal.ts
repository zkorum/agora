/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";

const subjectSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("account"), id: z.uuid() }).strict(),
    z
        .object({
            kind: z.literal("conversation"),
            id: z.number().int().positive(),
        })
        .strict(),
    z
        .object({ kind: z.literal("project"), id: z.number().int().positive() })
        .strict(),
    z
        .object({
            kind: z.literal("organization"),
            id: z.number().int().positive(),
        })
        .strict(),
    z
        .object({ kind: z.literal("opinion"), id: z.number().int().positive() })
        .strict(),
    z
        .object({
            kind: z.literal("ranking_item"),
            id: z.number().int().positive(),
        })
        .strict(),
]);

export const deletionRestoreJournalEntrySchema = z
    .object({
        id: z.uuid(),
        subject: subjectSchema,
        action: z.enum([
            "hide",
            "guest_merge",
            "restore",
            "begin_purge",
            "purge_complete",
        ]),
        occurredAt: z.date(),
        purgeEligibleAt: z.date().optional(),
        retainUntil: z.date(),
    })
    .strict()
    .refine(
        (entry) =>
            entry.action !== "guest_merge" || entry.subject.kind === "account",
    )
    .refine((entry) => entry.retainUntil > entry.occurredAt, {
        message: "Journal retention must cover the deletion event",
    });
