-- Replace the trigger predicates before the generated migration drops the
-- survey text columns. Selection removal and privacy redaction still apply.
DROP TRIGGER export_option_redaction ON survey_question_option;
DROP TRIGGER export_answer_clear ON survey_answer;
DROP TRIGGER export_selection_clear ON survey_answer_option;

CREATE TRIGGER export_option_redaction AFTER UPDATE OF current_content_id
    OR DELETE ON survey_question_option FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_answer_clear AFTER UPDATE OF deleted_at ON survey_answer
FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_selection_clear AFTER UPDATE OF deleted_at ON survey_answer_option
FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION redact_checkpoint_disclosure();

CREATE OR REPLACE FUNCTION redact_checkpoint_disclosure() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    cid integer;
BEGIN
    IF TG_TABLE_NAME = 'survey_answer_option' THEN
        SELECT conversation_id INTO cid FROM survey_answer WHERE id = OLD.survey_answer_id;
    ELSIF TG_TABLE_NAME = 'opinion_content' THEN
        SELECT conversation_id INTO cid FROM opinion WHERE id = OLD.opinion_id;
    ELSIF TG_TABLE_NAME = 'opinion_moderation' THEN
        SELECT conversation_id INTO cid FROM opinion
        WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.opinion_id ELSE NEW.opinion_id END;
    ELSIF TG_TABLE_NAME IN ('survey_question_option', 'survey_question_content') THEN
        SELECT conversation_id INTO cid FROM survey_question WHERE id = OLD.survey_question_id;
    ELSIF TG_TABLE_NAME = 'survey_question_option_content' THEN
        SELECT q.conversation_id INTO cid FROM survey_question q
        JOIN survey_question_option o ON o.survey_question_id = q.id
        WHERE o.id = OLD.survey_question_option_id;
    ELSIF TG_TABLE_NAME = 'conversation' THEN
        cid := OLD.id;
    ELSE
        cid := OLD.conversation_id;
    END IF;
    UPDATE conversation_export_disclosure SET revision = revision + 1 WHERE conversation_id = cid;
    IF TG_TABLE_NAME = 'conversation_participant' THEN
        UPDATE analysis_export_vote_source e SET revision_id = NULL
        FROM vote_content vc JOIN vote v ON v.id = vc.vote_id
        WHERE e.revision_id = vc.id AND v.participant_id = OLD.id;
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL
        WHERE response_id IN (SELECT id FROM survey_response
            WHERE conversation_id = cid AND participant_id = OLD.user_id);
    ELSIF TG_TABLE_NAME = 'survey_response' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL
        WHERE response_id = OLD.id;
    ELSIF TG_TABLE_NAME = 'survey_answer' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL
        WHERE answer_id = OLD.id;
    ELSIF TG_TABLE_NAME = 'survey_answer_option' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL
        WHERE option_selection_id = OLD.id;
    ELSIF TG_TABLE_NAME = 'survey_config' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL
        WHERE snapshot_id IN (SELECT id FROM survey_aggregate_snapshot WHERE survey_config_id = OLD.id)
          AND response_id IS NOT NULL;
    ELSIF TG_TABLE_NAME = 'survey_question' THEN
        IF TG_OP = 'UPDATE' AND NEW.current_content_id IS NULL THEN
            UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
                option_selection_id = NULL
            WHERE question_content_id IN (SELECT id FROM survey_question_content WHERE survey_question_id = OLD.id)
              AND response_id IS NOT NULL;
        END IF;
    ELSIF TG_TABLE_NAME = 'survey_question_option' THEN
        IF TG_OP = 'UPDATE' AND NEW.current_content_id IS NULL THEN
            UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
                option_selection_id = NULL
            WHERE option_content_id IN (SELECT id FROM survey_question_option_content WHERE survey_question_option_id = OLD.id)
              AND response_id IS NOT NULL;
        END IF;
    ELSIF TG_TABLE_NAME = 'survey_question_content' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL
        WHERE question_content_id = OLD.id;
    ELSIF TG_TABLE_NAME = 'survey_question_option_content' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL
        WHERE option_content_id = OLD.id;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION redact_export_account() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    WITH affected AS (
        SELECT conversation_id FROM conversation_participant WHERE user_id = OLD.id
        UNION SELECT conversation_id FROM opinion WHERE author_id = OLD.id
        UNION SELECT conversation_id FROM survey_response WHERE participant_id = OLD.id
    ), locked AS MATERIALIZED (
        SELECT d.conversation_id FROM conversation_export_disclosure d JOIN affected USING (conversation_id)
        ORDER BY d.conversation_id FOR UPDATE OF d
    )
    UPDATE conversation_export_disclosure d SET revision = revision + 1
    FROM locked WHERE d.conversation_id = locked.conversation_id;
    IF TG_OP = 'DELETE' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL, option_selection_id = NULL
        WHERE response_id IN (SELECT id FROM survey_response WHERE participant_id = OLD.id);
        RETURN OLD;
    END IF;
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
