/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { zodSlugId } from "./zod-slug-id.js";
import { zodModerationReason } from "./zod.js";

export const moderationContext = z.strictObject({ conversationSlugId: zodSlugId });
const scope = z.enum(["activity", "project"]);
const restriction = z.enum(["contributions", "all"]);
const reference = z.uuid();
export const moderationTarget = moderationContext.extend({
    contributionSlugId: zodSlugId,
    scope,
});
export const moderationPreview = z.strictObject({
    username: z.string(),
    revision: z.string(),
    contributions: z.array(z.strictObject({
        conversationTitle: z.string(),
        contributionSlugId: zodSlugId,
        text: z.string(),
    })),
    activeRestriction: restriction.optional(),
});
export const moderationDecision = moderationTarget.extend({
    decisionSlugId: reference,
    revision: z.string().length(64),
    moveAll: z.boolean(),
    restriction: z.enum(["none", "contributions", "all"]),
    reason: zodModerationReason,
    explanation: z.string().trim().max(900),
});
export const moderationReference = moderationContext.extend({ decisionSlugId: reference });
export const moderationLift = moderationReference.extend({ restrictionSlugId: reference });
export const moderationOutcome = z.strictObject({ confirmed: z.boolean() });
export const participantRestrictions = z.strictObject({
    restrictions: z.array(z.strictObject({
        restrictionSlugId: reference,
        username: z.string(),
        moderator: z.string().optional(),
        scope,
        restriction,
        reason: zodModerationReason,
        explanation: z.string(),
        createdAt: z.iso.datetime(),
    })),
});
export const participantModerationNotice = z.strictObject({
    type: z.literal("participant_moderation"),
    slugId: zodSlugId,
    createdAt: z.iso.datetime(),
    isRead: z.boolean(),
    scope,
    title: z.string(),
    restriction: z.enum(["contributions", "all", "lifted"]),
    remainingRestriction: z.enum(["contributions", "all", "activities"]).optional(),
    reason: zodModerationReason,
    explanation: z.string(),
});
