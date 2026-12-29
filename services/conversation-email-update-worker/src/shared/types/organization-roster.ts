/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { shortSlugIdSchema as organizationSlugId } from "./zod-slug-id.js";
import { zodOrganizationRole } from "../organizationAccess.js";
import { organizationHandle } from "./organization-handles.js";
import { zodEmail, normalizeEmail } from "./zod-email.js";

const slugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
export const organizationInvitationSlugId = slugId;

export const organizationInvitationReviewRequest = z.strictObject({
    invitationReference: z.union([slugId, z.uuid()]),
});
export const organizationInvitationReviewResponse = z.discriminatedUnion("status", [
    z.strictObject({
        status: z.literal("pending"),
        invitationSlugId: slugId,
        organizationName: z.string(),
        email: z.email(),
        role: zodOrganizationRole,
        expiresAt: z.iso.datetime(),
    }),
    z.strictObject({
        status: z.literal("accepted"),
        invitationSlugId: slugId,
        organizationSlugId,
    }),
    z.strictObject({ status: z.literal("unavailable") }),
]);
export const organizationInvitationRespondRequest = z.strictObject({
    invitationSlugId: slugId,
    decision: z.enum(["accept", "decline"]),
});
export const organizationInvitationRespondResponse = z.strictObject({
    status: z.enum(["accepted", "declined"]),
});

export const organizationReceivedInvitationsRequest = z.strictObject({});
export const organizationReceivedInvitationsResponse = z.strictObject({
    invitations: z.array(
        z.strictObject({
            invitationSlugId: organizationInvitationSlugId,
            organizationName: z.string(),
            role: zodOrganizationRole,
            createdAt: z.iso.datetime(),
            expiresAt: z.iso.datetime(),
        }),
    ),
});

export const organizationMembershipsRequest = z.strictObject({});
export const organizationMembershipsResponse = z.strictObject({
    organizations: z.array(
        z.strictObject({
            organizationSlugId,
            name: z.string(),
            role: zodOrganizationRole,
            organizationHandle: organizationHandle.optional(),
            description: z.string().optional(),
            imageUrl: z.url().optional(),
            publicProfile: z.strictObject({ organizationHandle }).optional(),
        }),
    ),
});

export const organizationRosterRequest = z.strictObject({ organizationSlugId });
export const organizationMembershipStatusResponse = z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("active"), role: zodOrganizationRole }),
    z.strictObject({ status: z.literal("organization_deleted") }),
    z.strictObject({ status: z.literal("membership_ended") }),
    z.strictObject({ status: z.literal("unavailable") }),
]);
export const organizationRosterResponse = z.strictObject({
    organizationSlugId,
    name: z.string(),
    viewerRole: zodOrganizationRole,
    members: z.array(
        z.strictObject({
            username: z.string(),
            role: zodOrganizationRole,
            email: z.email().optional(),
            isViewer: z.boolean(),
            edit: z.strictObject({
                organizationMembershipSlugId: slugId,
                canChangeRole: z.boolean(),
            }).optional(),
        }),
    ),
});

export const organizationPendingInvitation = z.strictObject({
    invitationSlugId: slugId,
    email: z.email(),
    role: zodOrganizationRole,
    expiresAt: z.iso.datetime(),
});
export const organizationPendingInvitationsResponse = z.strictObject({
    invitations: z.array(organizationPendingInvitation),
});
export const organizationInvitationEmailCheckRequest = z.strictObject({
    organizationSlugId,
    email: z.string().transform(normalizeEmail).pipe(zodEmail),
});
export const organizationInvitationEmailCheckResponse = z.strictObject({
    status: z.enum(["allowed", "invalid", "disposable"]),
});
export type OrganizationInvitationEmailCheck = z.infer<
    typeof organizationInvitationEmailCheckResponse
>;
export const organizationInvitationEmailRejected = z.strictObject({
    status: z.enum(["invalid", "disposable"]),
});
export const organizationInvitationCreateRequest = organizationInvitationEmailCheckRequest.extend({
    role: zodOrganizationRole,
});
export const organizationRoleChangeRequest = z.strictObject({
    organizationSlugId,
    organizationMembershipSlugId: slugId,
    expectedRole: zodOrganizationRole,
    role: zodOrganizationRole,
});
export const organizationRoleChangeResponse = z.strictObject({
    organizationMembershipSlugId: slugId,
    role: zodOrganizationRole,
});
export const organizationRoleChangeConflict = z.strictObject({
    reason: z.enum(["membership_changed", "role_changed", "last_admin"]),
});
export const organizationMemberRemovalRequest = organizationRoleChangeRequest.omit({ role: true });
export const organizationMemberRemovalResponse = organizationRoleChangeResponse.omit({ role: true });
export const organizationInvitationTarget = z.strictObject({
    organizationSlugId,
    invitationSlugId: organizationInvitationSlugId,
});
export const organizationInvitationStatusResponse = z.strictObject({
    status: z.enum(["pending", "accepted", "declined", "revoked", "expired", "unavailable"]),
});
