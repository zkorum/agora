/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { shortSlugIdSchema } from "./zod-slug-id.js";
import { projectSlugIdSchema } from "./project-links.js";
import { normalizeEmail, zodEmail } from "./zod-email.js";

const slugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
const invitationReference = z.union([slugId, z.uuid()]);
const organization = z.strictObject({
    organizationSlugId: shortSlugIdSchema,
    organizationHandle: z.string().optional(),
    imageUrl: z.url().optional(),
    name: z.string(),
});
const project = z.strictObject({ projectSlugId: projectSlugIdSchema });
const sendingOrganization = project.extend({ senderSlugId: shortSlugIdSchema });
const target = sendingOrganization.extend({ targetSlugId: shortSlugIdSchema });
const dates = {
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
};

const invitation = z.strictObject({
    invitationSlugId: slugId,
    projectTitle: z.string(),
    sender: organization,
    // A fixed recipient is absent when the verified invitee chooses an organization.
    recipient: organization.optional(),
    ...dates,
});

export const projectOwnershipReadRequest = project;
export const projectOwnershipReadResponse = z.strictObject({
    owners: z.array(organization),
    senderSlugIds: z.array(shortSlugIdSchema),
    invitations: z.array(
        invitation
            .extend({ recipientEmail: zodEmail.optional() })
            .refine(
                (row) =>
                    (row.recipient === undefined) !==
                    (row.recipientEmail === undefined),
            ),
    ),
});
export const projectOwnershipEmailRequest = sendingOrganization.extend({
    email: z.string().transform(normalizeEmail).pipe(zodEmail),
});
export const projectOwnershipEmailResponse = z.strictObject({
    status: z.literal("pending"),
    invitationSlugId: slugId,
});
export const projectOwnershipSearchRequest = sendingOrganization.extend({
    query: z.string().trim().min(1).max(200),
});
export const projectOwnershipSearchResponse = z.array(
    organization.extend({
        websiteUrl: z.url().optional(),
        action: z.enum(["owner", "pending", "add", "invite"]),
    }),
);
export const projectOwnershipChangeRequest = target.extend({
    action: z.enum(["add", "invite", "remove"]),
});
export const projectOwnershipChangeResponse = z.strictObject({
    status: z.enum([
        "accepted",
        "pending",
        "already_owner",
        "removed",
        "already_removed",
    ]),
    invitationSlugId: slugId.optional(),
});
export const projectOwnershipIncomingRequest = z.strictObject({});
export const projectOwnershipIncomingResponse = z.array(invitation);
export const projectOwnershipReviewRequest = z.strictObject({
    invitationSlugId: invitationReference,
});
export const projectOwnershipCancellationRequest =
    projectOwnershipReviewRequest;
export const projectOwnershipCancellationResponse = z.strictObject({
    revoked: z.boolean(),
});
export const projectOwnershipReviewResponse = z.discriminatedUnion("status", [
    invitation
        .extend({
            status: z.literal("pending"),
            organizations: z
                .array(organization.extend({ alreadyOwner: z.boolean() }))
                .optional(),
        })
        .refine(
            (row) =>
                (row.recipient === undefined) !==
                (row.organizations === undefined),
        ),
    project.extend({
        status: z.literal("accepted"),
        invitationSlugId: slugId,
        targetSlugId: shortSlugIdSchema.optional(),
    }),
    z.strictObject({ status: z.literal("declined"), invitationSlugId: slugId }),
    z.strictObject({ status: z.literal("unavailable") }),
]);
export const projectOwnershipDecisionRequest = projectOwnershipReviewRequest
    .extend({
        decision: z.enum(["accept", "decline", "cancel"]),
        targetSlugId: shortSlugIdSchema.optional(),
    })
    .refine(
        (row) => row.targetSlugId === undefined || row.decision === "accept",
    );
export const projectOwnershipDecisionResponse = z.strictObject({
    status: z.enum(["accepted", "declined", "revoked"]),
});
