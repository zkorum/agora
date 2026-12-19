import type {
    ConversationModerationAction,
    ModerationReason,
    OpinionModerationAction,
} from "@/shared/types/zod.js";

export function toModerationProperties<
    Action extends ConversationModerationAction | OpinionModerationAction,
>({
    moderationAction,
    moderationExplanation,
    moderationReason,
    moderationCreatedAt,
    moderationUpdatedAt,
}: {
    moderationAction: Action | null;
    moderationExplanation: string | null;
    moderationReason: ModerationReason | null;
    moderationCreatedAt: Date | null;
    moderationUpdatedAt: Date | null;
}) {
    if (
        moderationAction === null ||
        moderationReason === null ||
        moderationCreatedAt === null ||
        moderationUpdatedAt === null
    )
        return { status: "unmoderated" } as const;
    return {
        status: "moderated",
        action: moderationAction,
        explanation: moderationExplanation ?? "",
        reason: moderationReason,
        createdAt: moderationCreatedAt,
        updatedAt: moderationUpdatedAt,
    } as const;
}
