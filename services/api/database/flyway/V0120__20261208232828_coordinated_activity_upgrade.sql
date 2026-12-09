-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';

DO $$
BEGIN
    IF EXISTS (SELECT FROM ranking_score WHERE group_sources_snapshot IS NOT NULL
               AND group_sources_snapshot <> 'null'::jsonb) THEN
        RAISE EXCEPTION 'Legacy group context requires classification before its column can be removed';
    END IF;
END;
$$;
--> statement-breakpoint
ALTER TYPE "content_translation_source_kind" ADD VALUE 'gathering_field';
--> statement-breakpoint
ALTER TYPE "content_translation_source_kind" ADD VALUE 'gathering_response';
--> statement-breakpoint
ALTER TYPE "ranking_mode" ADD VALUE 'pairwise';
--> statement-breakpoint
ALTER TYPE "conversation_type" ADD VALUE 'gathering' BEFORE 'polis';
