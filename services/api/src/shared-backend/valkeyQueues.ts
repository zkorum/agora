/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
/**
 * Centralized Valkey queue key definitions
 *
 * All queue names are defined here for type safety and consistency.
 * This prevents typos and makes queue management easier.
 */

export const VALKEY_QUEUE_KEYS = {
    /**
     * Vote buffer index - sorted set for ordering votes by timestamp
     * Used by: voteBuffer.ts
     * Members use getBufferedVoteKey; score is the timestamp.
     */
    VOTE_BUFFER_INDEX: "queue:votes:index",

    /**
     * Vote buffer data - hash storing full vote JSON data
     * Used by: voteBuffer.ts
     * Fields match the vote buffer index members.
     */
    VOTE_BUFFER_DATA: "queue:votes:data",

    /**
     * Import buffer queue - stores CSV import requests for batch processing
     * Used by: importBuffer.ts
     * Pattern: Import requests are added here and processed every 1s
     */
    IMPORT_BUFFER: "queue:imports",

    /**
     * Import worker events - stores worker events for API SSE fanout
     * Used by: import-worker, API event bridge
     * Pattern: Worker pushes persisted notification events; API pops and broadcasts.
     */
    IMPORT_EVENTS: "queue:imports:events",

    /**
     * Scoring dirty set: conversations needing Solidago rescoring.
     * comparisonQueue.ts writes with ZADD; scoring-worker consumes with ZPOPMIN.
     * Sorted set of conversationId:slugId members, lightest work first.
     */
    SCORING_DIRTY_SOLIDAGO: "scoring:dirty:solidago",

    /**
     * Opinion-group analysis queue: conversations that may need math work.
     * Used by: API/shared-backend scheduler (ZADD), math-updater Python worker (ZPOPMIN)
     * Pattern: Sorted set of conversationId strings. Score = enqueue timestamp in milliseconds.
     */
    ANALYSIS_DIRTY: "analysis:dirty",
    MAPPING_DESCRIPTION_DIRTY: "analysis:descriptions:dirty",
    MAPPING_TRANSLATION_DIRTY: "analysis:translations:dirty",

    /**
     * Content translation dirty set: individual translation work rows.
     * Used by: API (ZADD via Lua), content-translation-worker (ZPOPMIN)
     * Pattern: Sorted set of content_translation_work.id strings.
     * Score = priorityRank * large constant + enqueue timestamp in milliseconds.
     */
    CONTENT_TRANSLATION_DIRTY: "content-translation:dirty",

    /**
     * UCAN replay protection - key prefix for used UCAN hashes
     * Used by: index.ts (verifyUcan)
     * Pattern: Key = prefix + SHA-256(encodedUcan), Value = issuer DID, TTL = token remaining lifetime + 5s
     */
    UCAN_USED_PREFIX: "ucan:used:",
} as const;
