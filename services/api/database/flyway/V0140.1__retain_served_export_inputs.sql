CREATE OR REPLACE FUNCTION pin_waiting_closing_exports() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE conversation_export_generation SET view_snapshot_id = (
        SELECT v.id FROM conversation_view_snapshot v
        JOIN conversation_view_snapshot_checkpoint_reason r ON r.conversation_view_snapshot_id = v.id
        JOIN analysis_snapshot a ON a.id = v.analysis_snapshot_id
        WHERE v.conversation_id = NEW.id AND v.activated_at IS NOT NULL
          AND a.data_generation = NEW.closing_target_revision AND r.reason = 'conversation_closed'
        ORDER BY v.created_at DESC, v.id DESC LIMIT 1
    ), snapshot_pinned = true, pinned_input_mode = 'closing',
        waiting_closing_epoch = NULL, next_attempt_at = now()
    WHERE conversation_id = NEW.id AND waiting_closing_epoch = NEW.vote_buffer_epoch AND status = 'queued';
    RETURN NULL;
END;
$$;
-- Revoking export disclosure does not change certified numerical evidence.
CREATE OR REPLACE FUNCTION protect_certified_analysis_input()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.export_votes_revoked_at IS NULL AND NEW.export_votes_revoked_at IS NOT NULL
            AND to_jsonb(OLD) - 'export_votes_revoked_at' = to_jsonb(NEW) - 'export_votes_revoked_at' THEN
            RETURN NEW;
        END IF;
    END IF;
    IF EXISTS (SELECT FROM analysis_input_baseline
        WHERE input_snapshot_id = OLD.id OR baseline_input_snapshot_id = OLD.id)
      OR EXISTS (SELECT FROM analysis_snapshot WHERE input_snapshot_id = OLD.id) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_input_immutable',
            MESSAGE = 'certified or published analysis evidence cannot be changed';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER schedule_prune_after_activity_deletion AFTER UPDATE OF deleted_at ON conversation
FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION schedule_export_pruning();

CREATE TRIGGER export_activity_scope_redaction AFTER UPDATE OF deleted_at, project_id ON conversation
FOR EACH ROW WHEN ((OLD.deleted_at, OLD.project_id) IS DISTINCT FROM (NEW.deleted_at, NEW.project_id))
EXECUTE FUNCTION redact_checkpoint_disclosure();

CREATE TRIGGER export_statement_visibility_redaction AFTER UPDATE OF deleted_at, account_hidden_at ON opinion
FOR EACH ROW WHEN ((OLD.deleted_at, OLD.account_hidden_at) IS DISTINCT FROM (NEW.deleted_at, NEW.account_hidden_at))
EXECUTE FUNCTION redact_checkpoint_disclosure();

CREATE TRIGGER schedule_prune_after_close_mode AFTER UPDATE OF served_input_mode, served_result_revision
ON conversation_analysis_close FOR EACH ROW
WHEN ((OLD.served_input_mode, OLD.served_result_revision) IS DISTINCT FROM
    (NEW.served_input_mode, NEW.served_result_revision))
EXECUTE FUNCTION schedule_export_pruning();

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
        UNION ALL
        SELECT v.id FROM current_close x
        JOIN analysis_snapshot a ON a.conversation_id = x.conversation_id
          AND a.data_generation = x.served_result_revision
        JOIN conversation_view_snapshot v ON v.analysis_snapshot_id = a.id
        WHERE x.served_input_mode = 'live' AND v.activated_at IS NOT NULL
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
    UPDATE survey_export_answer SET answer_id = NULL, response_id = NULL, option_selection_id = NULL,
        other_text = NULL, answer_text = NULL WHERE id IN (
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
