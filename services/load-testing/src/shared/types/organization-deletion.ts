/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";

export const organizationDeletionRequest = z.strictObject({
    organizationSlugId: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
});
export const organizationDeletionProof = z
    .string()
    .regex(/^\d{13}\.[a-f0-9]{64}\.[a-f0-9]{64}$/);
export const organizationDeletionProofRequest =
    organizationDeletionRequest.extend({
        reviewProof: organizationDeletionProof,
    });

const blocked = z.strictObject({
    kind: z.literal("blocked"),
    projectCount: z.number().int().positive(),
});
const deleted = z.strictObject({ kind: z.literal("deleted") });
export const organizationDeletionReview = z.discriminatedUnion("kind", [
    blocked,
    z.strictObject({
        kind: z.literal("ready"),
        name: z.string(),
        reviewProof: organizationDeletionProof,
    }),
]);
export const organizationDeletionConfirmation = z.discriminatedUnion("kind", [
    blocked,
    deleted,
]);
export const organizationDeletionOutcome = z.discriminatedUnion("kind", [
    deleted,
    z.strictObject({ kind: z.literal("unconfirmed") }),
]);
