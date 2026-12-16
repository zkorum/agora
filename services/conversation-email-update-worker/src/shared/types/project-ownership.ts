/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { projectSlugIdSchema } from "./project-links.js";

const slugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
const invitationReference = z.union([slugId, z.uuid()]);
const organization = z.strictObject({
    organizationSlugId: slugId,
    organizationHandle: z.string().optional(),
    name: z.string(),
});
const project = z.strictObject({ projectSlugId: projectSlugIdSchema });
const sendingOrganization = project.extend({ senderSlugId: slugId });
const target = sendingOrganization.extend({ targetSlugId: slugId });
const dates = {
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
};

const invitation = z.strictObject({
    invitationSlugId: slugId,
    projectTitle: z.string(),
    sender: organization,
    recipient: organization,
    ...dates,
});

export const projectOwnershipReadRequest = project;
export const projectOwnershipReadResponse = z.strictObject({
    owners: z.array(organization),
    senderSlugIds: z.array(slugId),
    invitations: z.array(invitation),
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
    invitation.extend({ status: z.literal("pending") }),
    project.extend({ status: z.literal("accepted"), invitationSlugId: slugId }),
    z.strictObject({ status: z.literal("declined"), invitationSlugId: slugId }),
    z.strictObject({ status: z.literal("unavailable") }),
]);
export const projectOwnershipDecisionRequest =
    projectOwnershipReviewRequest.extend({
        decision: z.enum(["accept", "decline", "cancel"]),
    });
export const projectOwnershipDecisionResponse = z.strictObject({
    status: z.enum(["accepted", "declined", "revoked"]),
});
