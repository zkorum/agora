/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import {
    type SupportedDisplayLanguageCodes,
    ZodSupportedDisplayLanguageCodes,
} from "../languages.js";
import {
    zodRegularNotificationItem,
    zodParticipationMode,
    zodConversationTypeConfig,
    zodComparisonCloseSelectionVersion,
    zodParticipantStatements,
    zodPreferredOpinionGroupCount,
    zodProjectSlug,
    zodConversationProjectAssignment,
    zodSlugId,
} from "./zod.js";

/**
 * Server-Sent Events (SSE) type definitions
 * Defines the structure of all SSE events sent from backend to frontend
 */

// Event-specific data schemas and types

export function buildRealtimeConversationTopic({
    conversationSlugId,
}: {
    conversationSlugId: string;
}): string {
    return `conversation:${conversationSlugId}`;
}

export function buildContentTranslationTopic({
    conversationSlugId,
    targetLanguageCode,
}: {
    conversationSlugId: string;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): string {
    return `translation:conversation:${conversationSlugId}:target:${targetLanguageCode}`;
}

export function buildProjectContentTranslationTopic({
    projectSlug,
    targetLanguageCode,
}: {
    projectSlug: string;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): string {
    return `translation:project:${projectSlug}:target:${targetLanguageCode}`;
}

/**
 * Data sent when a client successfully connects to the SSE stream
 */
export const zodSSEConnectedData = z
    .object({
        userId: z.string().optional(),
        timestamp: z.number(),
    })
    .strict();
export type SSEConnectedData = z.infer<typeof zodSSEConnectedData>;

/**
 * Data sent when a new notification is created
 */
export const zodSSENotificationData = z
    .object({
        notification: zodRegularNotificationItem,
    })
    .strict();

/**
 * Data sent when a new conversation should appear in feeds.
 */
export const zodSSENewConversationData = z
    .object({
        timestamp: z.number(),
    })
    .strict();

/**
 * Data sent when a new opinion should appear in a conversation.
 */
export const zodSSENewOpinionData = z
    .object({
        conversationSlugId: zodSlugId,
        opinionSlugId: zodSlugId,
        timestamp: z.number(),
    })
    .strict();
export type SSENewOpinionData = z.infer<typeof zodSSENewOpinionData>;

/**
 * Data sent when engagement rankings change on the "Following" feed
 */
export const zodSSEPopularConversationData = z
    .object({
        topConversationSlugIdList: z.array(zodSlugId),
    })
    .strict();

/**
 * Data sent when a conversation has a newer analysis snapshot available.
 */
const zodSSEConversationAnalysisUpdatedBaseData = z
    .object({
        conversationSlugId: zodSlugId,
        conversationViewSnapshotId: z.number().int().positive(),
        analysisSnapshotId: z.number().int().positive(),
        checkpointChanged: z.boolean(),
        displayableGroupCounts: z.array(z.number().int().min(2).max(6)),
        opinionCount: z.number().int().nonnegative().optional(),
        voteCount: z.number().int().nonnegative().optional(),
        participantCount: z.number().int().nonnegative().optional(),
        totalOpinionCount: z.number().int().nonnegative().optional(),
        totalVoteCount: z.number().int().nonnegative().optional(),
        totalParticipantCount: z.number().int().nonnegative().optional(),
        moderatedOpinionCount: z.number().int().nonnegative().optional(),
        hiddenOpinionCount: z.number().int().nonnegative().optional(),
        isClosed: z.boolean().optional(),
        closedSelectionChanged: z.literal(true).optional(),
        closingCheckpointIds: z
            .array(z.number().int().positive())
            .min(1)
            .optional(),
        timestamp: z.number(),
    })
    .strict();

export const zodSSEConversationAnalysisUpdatedData = z.discriminatedUnion(
    "changeKind",
    [
        zodSSEConversationAnalysisUpdatedBaseData.extend({
            changeKind: z.literal("snapshot"),
        }),
        zodSSEConversationAnalysisUpdatedBaseData.extend({
            changeKind: z.literal("latest_state"),
        }),
        zodSSEConversationAnalysisUpdatedBaseData.extend({
            changeKind: z.literal("descriptions"),
            locales: z.array(ZodSupportedDisplayLanguageCodes).min(1),
            candidateIds: z.array(z.number().int().positive()).min(1),
        }),
    ],
);
export type SSEConversationAnalysisUpdatedData = z.infer<
    typeof zodSSEConversationAnalysisUpdatedData
>;

/**
 * Data sent when the comment tab's current server-side counters changed.
 */
export const zodSSEConversationCommentStatsUpdatedData = z
    .object({
        conversationSlugId: zodSlugId,
        conversationViewSnapshotId: z.number().int().positive(),
        opinionCount: z.number().int().nonnegative(),
        voteCount: z.number().int().nonnegative(),
        participantCount: z.number().int().nonnegative(),
        totalOpinionCount: z.number().int().nonnegative(),
        totalVoteCount: z.number().int().nonnegative(),
        totalParticipantCount: z.number().int().nonnegative(),
        moderatedOpinionCount: z.number().int().nonnegative(),
        hiddenOpinionCount: z.number().int().nonnegative(),
        isClosed: z.boolean(),
        opinionVoteCounts: z
            .array(
                z
                    .object({
                        opinionSlugId: zodSlugId,
                        numParticipants: z.number().int().nonnegative(),
                        numAgrees: z.number().int().nonnegative(),
                        numDisagrees: z.number().int().nonnegative(),
                        numPasses: z.number().int().nonnegative(),
                    })
                    .strict(),
            )
            .default([]),
        timestamp: z.number(),
    })
    .strict();
export type SSEConversationCommentStatsUpdatedData = z.infer<
    typeof zodSSEConversationCommentStatsUpdatedData
>;

// Live statement feedback is independent of the published analysis frame.
export const zodSSEOpinionVoteCountsUpdatedData = z
    .object({
        conversationSlugId: zodSlugId,
        opinionVoteCounts:
            zodSSEConversationCommentStatsUpdatedData.shape.opinionVoteCounts,
        timestamp: z.number().int().nonnegative(),
    })
    .strict();

/**
 * Data sent when a ranking conversation's current aggregate counters changed.
 */
export const zodSSEConversationRankingStatsUpdatedData = z
    .object({
        conversationSlugId: zodSlugId,
        rankingStatsSnapshotId: z.number().int().positive(),
        checkpointChanged: z.boolean(),
        closedSelectionChanged: z.literal(true).optional(),
        comparisonCloseSelectionVersion:
            zodComparisonCloseSelectionVersion.optional(),
        opinionCount: z.number().int().nonnegative(),
        voteCount: z.number().int().nonnegative(),
        participantCount: z.number().int().nonnegative(),
        totalOpinionCount: z.number().int().nonnegative(),
        totalVoteCount: z.number().int().nonnegative(),
        totalParticipantCount: z.number().int().nonnegative(),
        moderatedOpinionCount: z.literal(0),
        hiddenOpinionCount: z.literal(0),
        isClosed: z.boolean(),
        timestamp: z.number(),
    })
    .strict();
export type SSEConversationRankingStatsUpdatedData = z.infer<
    typeof zodSSEConversationRankingStatsUpdatedData
>;

/**
 * Data sent when conversation settings that affect live views change.
 */
export const zodSSEConversationSettingsData = z
    .object({
        isIndexed: z.boolean(),
        participationMode: zodParticipationMode,
        aiLabelingEnabled: z.boolean(),
        presentation: zodConversationTypeConfig,
        // Retained events from before this setting leave the cached policy unchanged.
        participantStatements: zodParticipantStatements.optional(),
        preferredOpinionGroupCount: zodPreferredOpinionGroupCount,
        isClosed: z.boolean(),
        isFinalizing: z.boolean().optional(),
        projectAssignment: zodConversationProjectAssignment.optional(),
        gathering: z
            .object({ allowNewResponses: z.boolean() })
            .strict()
            .optional(),
    })
    .strict()
    .refine(
        (settings) =>
            settings.participantStatements === undefined ||
            settings.participantStatements.supported ===
                (settings.presentation.conversationType === "polis" ||
                    (settings.presentation.conversationType ===
                        "prioritizing" &&
                        settings.presentation.prioritizationType ===
                            "comparisons")),
        {
            path: ["participantStatements"],
            message: "Statement capability must match the conversation family",
        },
    )
    .refine(
        (settings) =>
            settings.gathering === undefined ||
            settings.presentation.conversationType === "gathering",
        {
            path: ["gathering"],
            message: "Gathering settings require a Gathering conversation",
        },
    );

export const zodSSEConversationSettingsUpdatedData = z
    .object({
        conversationSlugId: zodSlugId,
        settings: zodSSEConversationSettingsData,
        timestamp: z.number(),
    })
    .strict();
export type SSEConversationSettingsUpdatedData = z.infer<
    typeof zodSSEConversationSettingsUpdatedData
>;

export const zodSSEComparisonItemsUpdatedData = z
    .object({
        conversationSlugId: zodSlugId,
        timestamp: z.number(),
    })
    .strict();

export const zodSSEConversationSurveyUpdatedData = z
    .object({
        conversationSlugId: zodSlugId,
        configChanged: z.boolean(),
        timestamp: z.number(),
    })
    .strict();

const zodSSEContentTranslationSubject = z.discriminatedUnion("kind", [
    z
        .object({
            kind: z.literal("conversation"),
            conversationSlugId: zodSlugId,
            sourceVersion: z.uuid(),
        })
        .strict(),
    z
        .object({
            kind: z.literal("opinion"),
            conversationSlugId: zodSlugId,
            opinionSlugId: zodSlugId,
            sourceVersion: z.uuid(),
        })
        .strict(),
    z
        .object({
            kind: z.literal("survey_question"),
            conversationSlugId: zodSlugId,
            questionSlugId: zodSlugId,
            sourceVersion: z.uuid(),
        })
        .strict(),
    z
        .object({
            kind: z.literal("project"),
            projectSlug: zodProjectSlug,
            sourceVersion: z.uuid(),
        })
        .strict(),
    z
        .object({
            kind: z.literal("ranking_item"),
            conversationSlugId: zodSlugId,
            itemSlugId: zodSlugId,
            sourceVersion: z.uuid(),
        })
        .strict(),
]);

export const zodSSEContentTranslationUpdatedData = z
    .object({
        subject: zodSSEContentTranslationSubject,
        targetLanguageCode: ZodSupportedDisplayLanguageCodes,
        status: z.enum(["completed", "failed"]),
        timestamp: z.number(),
    })
    .strict();
export type SSEContentTranslationUpdatedData = z.infer<
    typeof zodSSEContentTranslationUpdatedData
>;

export const zodSSESubscriptionReadyData = z
    .object({
        topics: z.array(z.string().min(1)),
        timestamp: z.number(),
    })
    .strict();

/**
 * Data sent when the server is shutting down
 */
export const zodSSEShutdownData = z
    .object({
        message: z.string(),
    })
    .strict();
export type SSEShutdownData = z.infer<typeof zodSSEShutdownData>;

/** Live activity only: deliberately no lifecycle fields or result reference. */
export const zodSSEConversationQvStatsUpdatedData = z
    .object({
        conversationSlugId: zodSlugId,
        qvStatsRevision: z.number().int().positive(),
        participantCount: z.number().int().nonnegative(),
    })
    .strict();

export const projectTopicPrefix = "project:";

export function projectTopic(sourceVersion: string) {
    return `${projectTopicPrefix}${sourceVersion}`;
}

export const zodSSEEventDataByType = {
    project_stats_updated: z.strictObject({
        sourceVersion: z.uuid(),
        participationCount: z.int().nonnegative(),
        voteCount: z.int().nonnegative(),
        conversationCount: z.int().nonnegative(),
        cards: z.array(z.strictObject({
            contentVersion: z.uuid(),
            participantCount: z.int().nonnegative(),
            opinionCount: z.int().nonnegative(),
        })).max(100),
    }),
    project_changed: z.strictObject({ sourceVersion: z.uuid() }),
    inbox_changed: z.strictObject({ timestamp: z.number(), management: z.boolean().optional() }),
    conversation_results_visibility_updated: z
        .object({ conversationSlugId: zodSlugId, timestamp: z.number() })
        .strict(),
    gathering_responses_updated: z
        .object({ conversationSlugId: zodSlugId, timestamp: z.number() })
        .strict(),
    conversation_qv_calculation_updated: z
        .object({
            conversationSlugId: zodSlugId,
            generation: z.number().int().positive(),
            status: z.enum(["open", "calculating", "ready", "failed"]),
            closeId: z.number().int().positive().optional(),
            closedSelectionChanged: z.literal(true).optional(),
        })
        .strict(),
    opinion_source_changed: z
        .object({
            conversationSlugId: zodSlugId,
            opinionSlugId: zodSlugId,
            previousSourceVersion: z.uuid(),
            sourceVersion: z.uuid(),
            timestamp: z.number(),
        })
        .strict(),
    resync_required: z
        .object({
            cursor: z.string(),
            reason: z.enum([
                "cursor_expired",
                "replay_limit",
                "replay_failed",
                "sources_changed",
            ]),
        })
        .strict(),
    opinion_redacted: z
        .object({
            conversationSlugId: zodSlugId,
            opinions: z
                .array(
                    z
                        .object({
                            opinionSlugId: zodSlugId,
                            action: z.enum([
                                "redact",
                                "unlink_author",
                                "hide_account",
                            ]),
                        })
                        .strict(),
                )
                .min(1)
                .max(100),
            timestamp: z.number(),
        })
        .strict(),
    opinion_updated: z
        .object({
            conversationSlugId: zodSlugId,
            opinionSlugId: zodSlugId,
            previousSourceVersion: z.uuid(),
            sourceVersion: z.uuid(),
            opinion: z.string(),
            sourceLanguageCode: z.string().nullable(),
            timestamp: z.number(),
        })
        .strict(),
    connected: zodSSEConnectedData,
    notification: zodSSENotificationData,
    new_conversation: zodSSENewConversationData,
    new_opinion: zodSSENewOpinionData,
    popular_conversation: zodSSEPopularConversationData,
    conversation_analysis_updated: zodSSEConversationAnalysisUpdatedData,
    opinion_vote_counts_updated: zodSSEOpinionVoteCountsUpdatedData,
    conversation_comment_stats_updated:
        zodSSEConversationCommentStatsUpdatedData,
    conversation_ranking_stats_updated:
        zodSSEConversationRankingStatsUpdatedData,
    conversation_qv_stats_updated: zodSSEConversationQvStatsUpdatedData,
    conversation_settings_updated: zodSSEConversationSettingsUpdatedData,
    comparison_items_updated: zodSSEComparisonItemsUpdatedData,
    conversation_survey_updated: zodSSEConversationSurveyUpdatedData,
    content_translation_updated: zodSSEContentTranslationUpdatedData,
    subscription_ready: zodSSESubscriptionReadyData,
    shutdown: zodSSEShutdownData,
} as const;

export type SSEEventDataByType = {
    [TEvent in keyof typeof zodSSEEventDataByType]: z.infer<
        (typeof zodSSEEventDataByType)[TEvent]
    >;
};

// SSE Event Types
export type SSEEventType = keyof typeof zodSSEEventDataByType;

// Base SSE Event structure
export interface SSEEvent<TEvent extends SSEEventType = SSEEventType> {
    event: TEvent;
    data: SSEEventDataByType[TEvent];
}

// Typed event unions for each event type

export type SSEConnectedEvent = SSEEvent<"connected">;
export type SSENotificationEvent = SSEEvent<"notification">;
export type SSENewConversationEvent = SSEEvent<"new_conversation">;
export type SSENewOpinionEvent = SSEEvent<"new_opinion">;
export type SSEOpinionUpdatedEvent = SSEEvent<"opinion_updated">;
export type SSEPopularConversationEvent = SSEEvent<"popular_conversation">;
export type SSEConversationAnalysisUpdatedEvent =
    SSEEvent<"conversation_analysis_updated">;
export type SSEConversationCommentStatsUpdatedEvent =
    SSEEvent<"conversation_comment_stats_updated">;
export type SSEConversationRankingStatsUpdatedEvent =
    SSEEvent<"conversation_ranking_stats_updated">;
export type SSEConversationSettingsUpdatedEvent =
    SSEEvent<"conversation_settings_updated">;
export type SSEConversationSurveyUpdatedEvent =
    SSEEvent<"conversation_survey_updated">;
export type SSEContentTranslationUpdatedEvent =
    SSEEvent<"content_translation_updated">;
export type SSESubscriptionReadyEvent = SSEEvent<"subscription_ready">;
export type SSEShutdownEvent = SSEEvent<"shutdown">;

/**
 * Union of all possible SSE events
 */
export type AnySSEEvent =
    | SSEEvent<"project_stats_updated">
    | SSEEvent<"project_changed">
    | SSEEvent<"inbox_changed">
    | SSEEvent<"conversation_results_visibility_updated">
    | SSEEvent<"gathering_responses_updated">
    | SSEEvent<"comparison_items_updated">
    | SSEEvent<"conversation_qv_calculation_updated">
    | SSEEvent<"opinion_source_changed">
    | SSEEvent<"resync_required">
    | SSEEvent<"opinion_redacted">
    | SSEEvent<"opinion_vote_counts_updated">
    | SSEConnectedEvent
    | SSENotificationEvent
    | SSENewConversationEvent
    | SSENewOpinionEvent
    | SSEOpinionUpdatedEvent
    | SSEPopularConversationEvent
    | SSEConversationAnalysisUpdatedEvent
    | SSEConversationCommentStatsUpdatedEvent
    | SSEConversationRankingStatsUpdatedEvent
    | SSEEvent<"conversation_qv_stats_updated">
    | SSEConversationSettingsUpdatedEvent
    | SSEConversationSurveyUpdatedEvent
    | SSEContentTranslationUpdatedEvent
    | SSESubscriptionReadyEvent
    | SSEShutdownEvent;
