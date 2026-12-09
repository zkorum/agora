-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET lock_timeout = '5s';
SET TIME ZONE 'UTC';
SET search_path = public, pg_temp;
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_organization_roles_1() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM organization_membership ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM organization_membership WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM organization_membership
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM organization_membership
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE organization_membership SET role = 'admin'
WHERE (role IS NULL) AND (organization_membership.id >= mb_lower AND organization_membership.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_organization_roles_1();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_organization_roles_1();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_comparison_subtypes_1() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM conversation ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM conversation WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM conversation
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM conversation
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE conversation SET prioritization_type = 'comparisons'
WHERE (conversation_type = 'prioritizing' AND ranking_config_id IS NOT NULL
  AND prioritization_type IS NULL) AND (conversation.id >= mb_lower AND conversation.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_comparison_subtypes_1();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_comparison_subtypes_1();
--> statement-breakpoint
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM vote v
        JOIN vote_content content ON content.id = v.current_content_id
        JOIN opinion_content statement ON statement.id = content.opinion_content_id
        WHERE statement.opinion_id <> v.opinion_id
    ) THEN
        RAISE EXCEPTION 'Current vote content references a different statement; review before repair';
    END IF;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_repair_vote_ownership() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM vote ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM vote WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM vote
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM vote
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        WITH replacements AS (
    INSERT INTO vote_content (vote_id, opinion_content_id, vote, created_at)
    SELECT v.id, content.opinion_content_id, content.vote, content.created_at
    FROM vote v
    JOIN vote_content content ON content.id = v.current_content_id
    WHERE content.vote_id <> v.id AND (v.id >= mb_lower AND v.id <= mb_boundary)
    RETURNING id, vote_id
)
UPDATE vote v
SET current_content_id = replacements.id
FROM replacements
WHERE v.id = replacements.vote_id;
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_repair_vote_ownership();
--> statement-breakpoint
DROP PROCEDURE public.agora_repair_vote_ownership();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_deletion_intent_1() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor uuid;
    mb_lower uuid;
    mb_boundary uuid;
    mb_high_water uuid;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM "user" ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM "user" WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM "user"
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM "user"
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE "user" SET deleted_at = clock_timestamp()
WHERE (is_deleted AND deleted_at IS NULL) AND ("user".id >= mb_lower AND "user".id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_deletion_intent_1();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_deletion_intent_1();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_deletion_intent_2() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM opinion ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM opinion WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM opinion
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM opinion
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE opinion source SET account_hidden_at = clock_timestamp()
FROM "user" account
WHERE (source.author_id = account.id AND account.is_deleted
  AND NOT source.is_seed AND source.account_hidden_at IS NULL) AND (source.id >= mb_lower AND source.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_deletion_intent_2();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_deletion_intent_2();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_deletion_intent_3() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM ranking_item ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM ranking_item WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM ranking_item
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM ranking_item
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE ranking_item source SET account_hidden_at = clock_timestamp()
FROM "user" account
WHERE (source.author_id = account.id AND account.is_deleted
  AND NOT source.is_seed AND source.account_hidden_at IS NULL) AND (source.id >= mb_lower AND source.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_deletion_intent_3();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_deletion_intent_3();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_deletion_intent_4() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM conversation ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM conversation WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM conversation
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM conversation
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE conversation child SET current_content_id = NULL, deleted_at = clock_timestamp()
FROM project parent
WHERE (child.project_id = parent.id AND parent.deleted_at IS NOT NULL
  AND parent.retired_for_account_deletion_at IS NULL
  AND child.deleted_at IS NULL) AND (child.id >= mb_lower AND child.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_deletion_intent_4();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_deletion_intent_4();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_deletion_intent_5() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM opinion ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM opinion WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM opinion
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM opinion
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE opinion child SET current_content_id = NULL, deleted_at = clock_timestamp()
FROM conversation parent
WHERE (child.conversation_id = parent.id AND parent.deleted_at IS NOT NULL
  AND child.deleted_at IS NULL) AND (child.id >= mb_lower AND child.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_deletion_intent_5();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_deletion_intent_5();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_deletion_intent_6() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM ranking_item ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM ranking_item WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM ranking_item
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM ranking_item
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE ranking_item child SET current_content_id = NULL, deleted_at = clock_timestamp()
FROM conversation parent
WHERE (child.conversation_id = parent.id AND parent.deleted_at IS NOT NULL
  AND child.deleted_at IS NULL) AND (child.id >= mb_lower AND child.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_deletion_intent_6();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_deletion_intent_6();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_deletion_intent_7() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM vote ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM vote WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM vote
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM vote
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE vote source SET retired_at = clock_timestamp()
FROM "user" account
WHERE (source.author_id = account.id AND account.deletion_reason = 'guest_merge'
  AND source.current_content_id IS NULL AND source.retired_at IS NULL) AND (source.id >= mb_lower AND source.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_deletion_intent_7();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_deletion_intent_7();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_replay_1() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM realtime_event_outbox ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM realtime_event_outbox WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM realtime_event_outbox
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM realtime_event_outbox
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE realtime_event_outbox SET delivered_at = clock_timestamp()
WHERE (delivery_id IS NOT NULL AND delivered_at IS NULL) AND (realtime_event_outbox.id >= mb_lower AND realtime_event_outbox.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_replay_1();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_replay_1();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_backfill_replay_2() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM realtime_event_outbox ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM realtime_event_outbox WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM realtime_event_outbox
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM realtime_event_outbox
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        UPDATE realtime_event_outbox SET event_type = 'opinion_source_changed', payload = payload - ARRAY['opinion', 'sourceLanguageCode']
WHERE (event_type = 'opinion_updated') AND (realtime_event_outbox.id >= mb_lower AND realtime_event_outbox.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_backfill_replay_2();
--> statement-breakpoint
DROP PROCEDURE public.agora_backfill_replay_2();
--> statement-breakpoint
-- Preserve legacy discovery for eligible conversations formerly using
-- "No project". The stored conversation is_indexed flag remains their intent.
WITH proposed AS (
    SELECT
        p.id,
        CASE WHEN EXISTS (
            SELECT 1
            FROM conversation AS c
            WHERE c.project_id = p.id
              AND c.is_indexed
              AND NOT c.is_importing
              AND c.deleted_at IS NULL
              AND c.current_content_id IS NOT NULL
        ) THEN 'listed'::directory_visibility
          ELSE 'unlisted'::directory_visibility END AS directory_visibility
    FROM project AS p
    WHERE p.auto_provisioned_for_organization_id IS NOT NULL
      AND p.deleted_at IS NULL
)
UPDATE project AS p
SET directory_visibility = proposed.directory_visibility,
    updated_at = CURRENT_TIMESTAMP
FROM proposed
WHERE p.id = proposed.id
  AND p.directory_visibility IS DISTINCT FROM proposed.directory_visibility;

--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_refresh_vote_tallies() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM opinion ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM opinion WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM opinion
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM opinion
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        WITH affected_opinions AS (
    SELECT DISTINCT v.opinion_id
    FROM vote v
    JOIN "user" voter ON voter.id = v.author_id
    WHERE voter.is_deleted AND v.current_content_id IS NOT NULL AND v.opinion_id >= mb_lower AND v.opinion_id <= mb_boundary
), tallies AS (
    SELECT affected.opinion_id,
        count(*) FILTER (WHERE NOT voter.is_deleted AND content.vote = 'agree') AS agrees,
        count(*) FILTER (WHERE NOT voter.is_deleted AND content.vote = 'disagree') AS disagrees,
        count(*) FILTER (WHERE NOT voter.is_deleted AND content.vote = 'pass') AS passes
    FROM affected_opinions affected
    LEFT JOIN vote v ON v.opinion_id = affected.opinion_id AND v.current_content_id IS NOT NULL
    LEFT JOIN "user" voter ON voter.id = v.author_id
    LEFT JOIN vote_content content ON content.id = v.current_content_id
    GROUP BY affected.opinion_id
)
UPDATE opinion statement
SET num_agrees = tallies.agrees, num_disagrees = tallies.disagrees, num_passes = tallies.passes
FROM tallies
WHERE statement.id = tallies.opinion_id;

UPDATE opinion o
SET vote_notification_voter_high_water_mark = GREATEST(
    o.vote_notification_voter_high_water_mark,
    o.num_agrees + o.num_disagrees + o.num_passes -
        CASE WHEN NOT o.is_seed AND EXISTS (
            SELECT 1 FROM vote v
            WHERE v.opinion_id = o.id AND v.author_id = o.author_id
              AND v.current_content_id IS NOT NULL
        ) THEN 1 ELSE 0 END
)
WHERE o.num_agrees + o.num_disagrees + o.num_passes > 0 AND (o.id >= mb_lower AND o.id <= mb_boundary);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_refresh_vote_tallies();
--> statement-breakpoint
DROP PROCEDURE public.agora_refresh_vote_tallies();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_refresh_live_analysis() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM conversation ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM conversation WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM conversation
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM conversation
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        WITH affected_conversations AS (
    SELECT statement.conversation_id
    FROM opinion statement
    JOIN "user" author ON author.id = statement.author_id
    WHERE author.is_deleted AND statement.conversation_id >= mb_lower AND statement.conversation_id <= mb_boundary AND NOT statement.is_seed AND statement.current_content_id IS NOT NULL
    UNION
    SELECT statement.conversation_id
    FROM vote v
    JOIN opinion statement ON statement.id = v.opinion_id
    JOIN "user" voter ON voter.id = v.author_id
    WHERE voter.is_deleted AND statement.conversation_id >= mb_lower AND statement.conversation_id <= mb_boundary AND v.current_content_id IS NOT NULL
    UNION
    SELECT response.conversation_id
    FROM survey_response response
    JOIN "user" respondent ON respondent.id = response.participant_id
    WHERE respondent.is_deleted AND response.conversation_id >= mb_lower AND response.conversation_id <= mb_boundary
), refreshed AS (
    UPDATE polis_conversation_config config
    SET analysis_data_generation = config.analysis_data_generation + 1
    FROM conversation c
    WHERE c.polis_config_id = config.id AND (c.id >= mb_lower AND c.id <= mb_boundary)
      AND c.id IN (SELECT conversation_id FROM affected_conversations)
      AND c.current_content_id IS NOT NULL AND NOT c.is_importing
      AND c.closed_finalized_at IS NULL
    RETURNING config.id, config.analysis_data_generation
), retargeted AS (
    UPDATE conversation c
    SET closing_target_revision = refreshed.analysis_data_generation
    FROM refreshed
    WHERE c.polis_config_id = refreshed.id AND c.is_closed AND c.closed_finalized_at IS NULL
    RETURNING c.id
)
INSERT INTO analysis_work_state (conversation_id, opinion_group_spec_id, dirty_since)
SELECT c.id, spec.id, now()
FROM conversation c
JOIN refreshed ON refreshed.id = c.polis_config_id
CROSS JOIN (
    SELECT DISTINCT ON (key) id FROM opinion_group_spec ORDER BY key, version DESC
) spec
ON CONFLICT (conversation_id, opinion_group_spec_id, uses_closing_inputs) DO UPDATE
SET dirty_since = COALESCE(analysis_work_state.dirty_since, EXCLUDED.dirty_since);
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_refresh_live_analysis();
--> statement-breakpoint
DROP PROCEDURE public.agora_refresh_live_analysis();
--> statement-breakpoint
CREATE OR REPLACE PROCEDURE public.agora_refresh_live_scoring() LANGUAGE plpgsql AS $batch$
DECLARE
    mb_cursor bigint;
    mb_lower bigint;
    mb_boundary bigint;
    mb_high_water bigint;
    mb_size integer := coalesce(nullif(current_setting('agora.migration_batch_size', true), ''), '5000')::integer;
    mb_pause_ms integer := coalesce(nullif(current_setting('agora.migration_batch_pause_ms', true), ''), '0')::integer;
BEGIN
    IF mb_size < 1 OR mb_size > 5000 THEN
        RAISE EXCEPTION 'migration_batch_size must be between 1 and 5000';
    END IF;
    IF mb_pause_ms < 0 OR mb_pause_ms > 1000 THEN
        RAISE EXCEPTION 'migration_batch_pause_ms must be between 0 and 1000';
    END IF;
    SELECT id INTO mb_high_water FROM conversation ORDER BY id DESC LIMIT 1;
    IF mb_high_water IS NULL THEN RETURN; END IF;
    LOOP
        IF mb_cursor IS NULL THEN
            SELECT id INTO mb_lower FROM conversation WHERE id <= mb_high_water ORDER BY id LIMIT 1;
        ELSE
            SELECT id INTO mb_lower FROM conversation
            WHERE id > mb_cursor AND id <= mb_high_water ORDER BY id LIMIT 1;
        END IF;
        EXIT WHEN mb_lower IS NULL;
        SELECT batch.id INTO mb_boundary FROM (
            SELECT id FROM conversation
            WHERE id >= mb_lower AND id <= mb_high_water
            ORDER BY id LIMIT mb_size
        ) batch ORDER BY batch.id DESC LIMIT 1;
        EXIT WHEN mb_boundary IS NULL;
        WITH refreshed AS (
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        scoring_invalidation_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation scope
    WHERE scope.ranking_config_id = config.id AND (scope.id >= mb_lower AND scope.id <= mb_boundary)
      AND scope.current_content_id IS NOT NULL AND scope.closed_finalized_at IS NULL
      AND (EXISTS (
          SELECT 1 FROM comparison_response result
          JOIN "user" account ON account.id = result.participant_id
          WHERE result.conversation_id = scope.id AND account.is_deleted
      ) OR EXISTS (
          SELECT 1 FROM ranking_item item
          JOIN "user" account ON account.id = item.author_id
          WHERE item.conversation_id = scope.id AND NOT item.is_seed
            AND item.current_content_id IS NOT NULL AND account.is_deleted
      ))
    RETURNING config.id, config.scoring_input_revision
)
UPDATE conversation scope
SET closing_target_revision = refreshed.scoring_input_revision
FROM refreshed
WHERE scope.ranking_config_id = refreshed.id AND scope.is_closed
  AND scope.closed_finalized_at IS NULL;
        mb_cursor := mb_boundary;
        COMMIT;
        IF mb_pause_ms > 0 THEN PERFORM pg_sleep(mb_pause_ms / 1000.0); END IF;
    END LOOP;
END;
$batch$;
--> statement-breakpoint
CALL public.agora_refresh_live_scoring();
--> statement-breakpoint
DROP PROCEDURE public.agora_refresh_live_scoring();
--> statement-breakpoint
RESET lock_timeout;
RESET search_path;
RESET TIME ZONE;
