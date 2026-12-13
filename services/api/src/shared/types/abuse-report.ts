/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { organizationHandle } from "./organization-handles.js";
import { projectAddressSchema } from "./project-links.js";
import { zodSlugId } from "./zod-slug-id.js";

const contribution = z.strictObject({
    conversationSlugId: zodSlugId,
    sourceVersion: z.uuid(),
});
const opinion = contribution.extend({
    kind: z.literal("opinion"),
    opinionSlugId: zodSlugId,
});
const response = contribution.extend({
    kind: z.literal("gatheringResponse"),
    responseSlugId: zodSlugId,
});
const item = contribution.extend({
    kind: z.literal("prioritizationItem"),
    itemSlugId: zodSlugId,
});
export const abuseTarget = z.discriminatedUnion("kind", [
    opinion,
    response,
    item,
    z.strictObject({
        kind: z.literal("conversation"),
        conversationSlugId: zodSlugId,
        sourceVersion: z.uuid().optional(),
    }),
    z.strictObject({
        kind: z.literal("projectConversation"),
        projectAddress: projectAddressSchema,
        sourceVersion: z.uuid(),
    }),
    z.strictObject({
        kind: z.literal("organization"),
        organizationHandle,
        organizationSlugId: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
        field: z.enum([
            "identity",
            "description",
            "logo",
            "cover",
            "website",
            "other",
        ]),
    }),
    z.strictObject({
        kind: z.literal("project"),
        projectAddress: projectAddressSchema,
        sourceVersion: z.uuid().optional(),
        field: z.enum([
            "identity",
            "description",
            "banner",
            "credit",
            "link",
            "other",
        ]),
    }),
    z.strictObject({
        kind: z.literal("user"),
        origin: z.discriminatedUnion("kind", [opinion, response]),
        username: z.string().min(1).max(128),
    }),
]);
export const abuseReason = z.enum([
    "off_topic",
    "duplicate",
    "misleading",
    "spam",
    "inappropriate",
    "harassment",
    "doxing",
    "impersonation",
    "malicious_link",
    "illegal",
    "facilitator_misconduct",
    "other",
]);
export const submitAbuseReport = z.strictObject({
    reportSlugId: z.uuid(),
    target: abuseTarget,
    reason: abuseReason,
    explanation: z.string().trim().min(1).max(2000).optional(),
    // Untrusted rendering context (e.g. a translation). Never used to identify a target.
    displayedText: z.string().max(12000).optional(),
});
export const reportReference = submitAbuseReport.pick({ reportSlugId: true });
export const reportReceipt = z.strictObject({
    reportSlugId: z.uuid(),
    kind: z.enum([
        "opinion",
        "gatheringResponse",
        "prioritizationItem",
        "conversation",
        "organization",
        "project",
        "user",
    ]),
    reason: abuseReason,
    createdAt: z.iso.datetime(),
    facilitatorStatus: z
        .enum(["open", "dismissed", "moderated", "unavailable"])
        .optional(),
    siteStatus: z.enum(["received", "reviewing", "action", "closed"]),
});
export const reportOutcome = z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("received"), receipt: reportReceipt }),
    z.strictObject({ status: z.literal("unconfirmed") }),
]);
export const myReportsRequest = z.strictObject({ before: z.uuid().optional() });
export const myReports = z.strictObject({
    reports: z.array(reportReceipt),
    next: z.uuid().optional(),
});
export const reviewTarget = z.strictObject({
    conversationSlugId: zodSlugId,
    contributionSlugId: zodSlugId,
});
export const reviewDetails = z.strictObject({
    reports: z.array(
        z.strictObject({
            reviewSlugId: z.uuid(),
            reason: abuseReason,
            explanation: z.string().optional(),
            sourceVersion: z.uuid(),
            status: z.enum(["open", "dismissed", "moderated", "unavailable"]),
        }),
    ),
});
export const reviewReference = reviewTarget.extend({
    decisionSlugId: z.uuid(),
});
export const dismissReports = reviewReference.extend({
    reviewSlugIds: z.array(z.uuid()).min(1).max(100),
});
export const reviewOutcome = z.strictObject({ confirmed: z.boolean() });
export const contributionReview = z.strictObject({
    contributionSlugId: zodSlugId,
    sourceVersion: z.uuid(),
    openCount: z.int().nonnegative(),
    hasHistory: z.boolean(),
    canModerate: z.boolean(),
    isSeed: z.boolean(),
});
