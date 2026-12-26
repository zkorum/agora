SET LOCAL lock_timeout = '5s';

ALTER TABLE conversation_analysis_close DISABLE TRIGGER conversation_analysis_close_provenance;

UPDATE conversation_analysis_close AS binding
SET served_input_mode = 'closing',
    served_result_revision = coalesce(
        (SELECT max(g.data_generation) FROM polis_analysis_close_generation g
         WHERE g.close_id = binding.id AND g.published_at IS NOT NULL),
        (SELECT nullif(c.processed_closing_revision, 0) FROM comparison_analysis_close c
         WHERE c.close_id = binding.id)
    )
WHERE binding.served_input_mode = 'live';

ALTER TABLE conversation_analysis_close ENABLE TRIGGER conversation_analysis_close_provenance;

DROP TRIGGER schedule_prune_after_close_mode ON conversation_analysis_close;
CREATE TRIGGER schedule_prune_after_close_result AFTER UPDATE OF served_result_revision
ON conversation_analysis_close FOR EACH ROW
WHEN (OLD.served_result_revision IS DISTINCT FROM NEW.served_result_revision)
EXECUTE FUNCTION schedule_export_pruning();

CREATE OR REPLACE FUNCTION protect_conversation_analysis_close()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    parent conversation%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_close_immutable',
            MESSAGE = 'historical analysis closes remain retention roots';
    END IF;
    IF TG_OP = 'UPDATE'
       AND (NEW.id, NEW.conversation_id, NEW.close_epoch, NEW.source_revision, NEW.finalized_at)
           IS DISTINCT FROM
           (OLD.id, OLD.conversation_id, OLD.close_epoch, OLD.source_revision, OLD.finalized_at) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_close_immutable',
            MESSAGE = 'analysis close provenance cannot be rebound';
    END IF;
    SELECT * INTO parent FROM conversation WHERE id = NEW.conversation_id FOR NO KEY UPDATE;
    IF parent.id IS NULL OR parent.current_content_id IS NULL OR parent.deleted_at IS NOT NULL
       OR parent.is_importing OR NOT parent.is_closed OR NOT parent.vote_buffer_drained
       OR parent.closed_finalized_at IS NULL
       OR parent.vote_buffer_epoch <> NEW.close_epoch
       OR parent.closing_target_revision IS DISTINCT FROM NEW.source_revision
       OR parent.closed_finalized_at IS DISTINCT FROM NEW.finalized_at THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_close_current',
            MESSAGE = 'only the current finalized close can change its result';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty(target_conversation_id integer)
RETURNS void LANGUAGE sql SET search_path = public, pg_temp AS $$
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        scoring_invalidation_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation
    WHERE conversation.id = target_conversation_id
      AND conversation.ranking_config_id = config.id
      AND conversation.conversation_type = 'prioritizing'
      AND conversation.closed_finalized_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_from_result()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE ranking_conversation_config config
        SET scoring_input_revision = config.scoring_input_revision + 1,
            updated_at = now()
        FROM conversation
        WHERE conversation.id = NEW.conversation_id
          AND conversation.ranking_config_id = config.id
          AND conversation.closed_finalized_at IS NULL;
        RETURN NEW;
    END IF;
    PERFORM mark_ranking_scoring_input_dirty(OLD.conversation_id);
    RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_inserted_comparisons()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation
    WHERE conversation.ranking_config_id = config.id
      AND conversation.closed_finalized_at IS NULL
      AND conversation.id IN (
          SELECT DISTINCT result.conversation_id
          FROM inserted_comparisons comparison
          JOIN comparison_response result ON result.id = comparison.comparison_response_id
      );
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_updated_comparisons()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        scoring_invalidation_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation
    WHERE conversation.ranking_config_id = config.id
      AND conversation.closed_finalized_at IS NULL
      AND conversation.id IN (
          SELECT DISTINCT result.conversation_id
          FROM (
              SELECT comparison_response_id FROM inserted_comparisons
              UNION
              SELECT comparison_response_id FROM deleted_comparisons
          ) comparison
          JOIN comparison_response result ON result.id = comparison.comparison_response_id
      );
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_deleted_comparisons()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        scoring_invalidation_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation
    WHERE conversation.ranking_config_id = config.id
      AND conversation.closed_finalized_at IS NULL
      AND conversation.id IN (
          SELECT DISTINCT result.conversation_id
          FROM deleted_comparisons comparison
          JOIN comparison_response result ON result.id = comparison.comparison_response_id
      );
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_deleted_user()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    target_conversation_id integer;
BEGIN
    FOR target_conversation_id IN
        SELECT scope.id FROM conversation scope
        WHERE scope.ranking_config_id IS NOT NULL AND scope.closed_finalized_at IS NULL AND (EXISTS (
            SELECT 1 FROM comparison_response result
            WHERE result.conversation_id = scope.id AND result.participant_id = NEW.id
        ) OR EXISTS (
            SELECT 1 FROM ranking_item item
            WHERE item.conversation_id = scope.id AND item.author_id = NEW.id
              AND NOT item.is_seed AND item.current_content_id IS NOT NULL
        ))
        ORDER BY scope.id
    LOOP
        PERFORM mark_ranking_scoring_input_dirty(target_conversation_id);
    END LOOP;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION prune_one_export_conversation() RETURNS boolean
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    cid integer;
    kept_inputs integer[];
    kept_surveys integer[];
    newest_analysis integer;
    newest_generation integer;
    removed boolean;
    vote_rows integer;
    answer_rows integer;
    batch_limit CONSTANT integer := 1000;
BEGIN
    SELECT conversation_id INTO cid FROM conversation_export_disclosure
      WHERE prune_after <= now() ORDER BY prune_after, conversation_id
      LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF cid IS NULL THEN RETURN false; END IF;
    SELECT current_content_id IS NULL OR deleted_at IS NOT NULL INTO removed FROM conversation WHERE id = cid;
    SELECT max(a.id), max(a.data_generation) INTO newest_analysis, newest_generation
    FROM analysis_snapshot a WHERE a.conversation_id = cid;
    WITH latest AS (
        SELECT id FROM conversation_view_snapshot
        WHERE conversation_id = cid AND activated_at IS NOT NULL AND analysis_snapshot_id IS NOT NULL
          AND close_replacement_generation IS NULL
        ORDER BY created_at DESC, id DESC LIMIT 1
    ), current_close AS (
        SELECT x.* FROM conversation_analysis_close x JOIN conversation c ON c.id = x.conversation_id
        WHERE c.id = cid AND c.is_closed AND c.vote_buffer_epoch = x.close_epoch
          AND c.closed_finalized_at = x.finalized_at AND c.closing_target_revision = x.source_revision
    ), closing AS (
        SELECT b.original_view_snapshot_id AS id
        FROM current_close x JOIN polis_analysis_close b ON b.close_id = x.id
        UNION ALL
        SELECT v.id FROM current_close x
        JOIN polis_analysis_close_generation g ON g.close_id = x.id AND g.published_at IS NOT NULL
          AND g.data_generation IN (
              x.served_result_revision,
              (SELECT max(latest.data_generation) FROM polis_analysis_close_generation latest
               WHERE latest.close_id = x.id AND latest.published_at IS NOT NULL)
          )
        JOIN conversation_view_snapshot v ON v.conversation_id = x.conversation_id
          AND v.close_replacement_generation = g.data_generation
    ), kept_views AS (
        SELECT id FROM latest UNION ALL SELECT id FROM closing
        UNION ALL SELECT g.view_snapshot_id FROM conversation_export_generation g
          JOIN conversation_export_request r ON r.generation_id = g.id
          WHERE g.conversation_id = cid AND g.status IN ('queued','processing')
            AND r.deleted_at IS NULL AND r.expires_at > now() AND r.status = 'processing'
        UNION ALL SELECT id FROM conversation_view_snapshot
          WHERE conversation_id = cid AND activated_at IS NULL AND
            (analysis_snapshot_id >= newest_analysis OR analysis_snapshot_id IN (
                SELECT persisted_analysis_snapshot_id FROM analysis_work_state WHERE conversation_id = cid
            ))
    )
    SELECT coalesce(array_agg(DISTINCT a.input_snapshot_id), '{}'),
           coalesce(array_agg(DISTINCT coalesce(s.source_survey_aggregate_snapshot_id, s.id))
             FILTER (WHERE s.id IS NOT NULL), '{}')
      INTO kept_inputs, kept_surveys
    FROM kept_views k JOIN conversation_view_snapshot v ON v.id = k.id
    JOIN analysis_snapshot a ON a.id = v.analysis_snapshot_id
    LEFT JOIN polis_analysis_close_generation g ON g.conversation_id = v.conversation_id
      AND g.data_generation = v.close_replacement_generation AND g.published_at IS NOT NULL
    LEFT JOIN polis_analysis_close b ON b.close_id = g.close_id
      AND b.opinion_group_spec_id = v.opinion_group_spec_id
    LEFT JOIN conversation_view_snapshot original ON original.id = b.original_view_snapshot_id
    LEFT JOIN survey_aggregate_snapshot s
      ON s.id = coalesce(v.survey_aggregate_snapshot_id, original.survey_aggregate_snapshot_id)
    WHERE NOT removed AND v.export_revoked_at IS NULL;

    SELECT kept_inputs || coalesce(array_agg(DISTINCT baseline_input_snapshot_id), '{}')
    INTO kept_inputs FROM analysis_input_baseline WHERE input_snapshot_id = ANY(kept_inputs);

    UPDATE analysis_snapshot SET export_inputs_captured = false
    WHERE conversation_id = cid AND export_inputs_captured AND input_snapshot_id <> ALL(kept_inputs)
      AND (removed OR id <= newest_analysis);
    UPDATE analysis_export_vote_source SET revision_id = NULL WHERE id IN (
        SELECT e.id FROM analysis_input_snapshot i JOIN analysis_export_vote_source e ON e.input_snapshot_id = i.id
        WHERE i.conversation_id = cid AND e.revision_id IS NOT NULL AND i.id <> ALL(kept_inputs)
          AND (removed OR i.data_generation < newest_generation OR EXISTS (
              SELECT 1 FROM analysis_snapshot a WHERE a.input_snapshot_id = i.id AND a.id <= newest_analysis
          ))
        LIMIT batch_limit
    );
    GET DIAGNOSTICS vote_rows = ROW_COUNT;
    UPDATE survey_aggregate_snapshot SET export_answers_captured = false
    WHERE conversation_id = cid AND export_answers_captured AND id <> ALL(kept_surveys)
      AND (removed OR analysis_snapshot_id <= newest_analysis);
    UPDATE survey_export_answer SET answer_id = NULL, response_id = NULL, option_selection_id = NULL WHERE id IN (
        SELECT e.id FROM survey_aggregate_snapshot s JOIN survey_export_answer e ON e.snapshot_id = s.id
        WHERE s.conversation_id = cid AND NOT s.export_answers_captured AND e.response_id IS NOT NULL
          AND s.id <> ALL(kept_surveys)
        LIMIT batch_limit
    );
    GET DIAGNOSTICS answer_rows = ROW_COUNT;

    UPDATE conversation_export_disclosure SET prune_after =
        CASE WHEN vote_rows = batch_limit OR answer_rows = batch_limit THEN clock_timestamp() END
    WHERE conversation_id = cid;
    RETURN true;
END;
$$;
