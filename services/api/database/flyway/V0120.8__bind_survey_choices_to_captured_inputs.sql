-- Numerical inputs and external survey authorization belong to different activities.
-- Validate the relationship at capture rather than retaining an account-level join.
CREATE FUNCTION guard_survey_choice_capture() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.qv_input_snapshot_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM qv_input_snapshot s JOIN qv_calculation c ON c.id = s.calculation_id
        WHERE s.id = NEW.qv_input_snapshot_id AND c.conversation_id = NEW.conversation_id
          AND c.input_snapshot_id IS NULL
    ) THEN
        RAISE EXCEPTION 'QV survey capture must belong to the unsealed ballot snapshot' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER survey_choice_capture_input_guard BEFORE INSERT OR UPDATE ON survey_choice_capture
FOR EACH ROW EXECUTE FUNCTION guard_survey_choice_capture();

CREATE FUNCTION guard_survey_choice_source() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM survey_choice_capture c JOIN conversation target ON target.id = c.conversation_id
        WHERE c.id = NEW.capture_id AND (
            NEW.project_id = target.project_id OR EXISTS (
                SELECT FROM survey_config cfg JOIN conversation owner ON owner.id = cfg.conversation_id
                WHERE cfg.id = NEW.survey_config_id AND cfg.deleted_at IS NULL
                  AND (owner.id = target.id OR (c.qv_input_snapshot_id IS NOT NULL
                    AND owner.project_id = target.project_id AND owner.conversation_type = 'polis'
                    AND owner.deleted_at IS NULL AND owner.current_content_id IS NOT NULL
                    AND NOT owner.is_importing AND EXISTS (
                        SELECT FROM conversation_link l WHERE l.source_conversation_id = owner.id
                        AND l.target_conversation_id = target.id
                    )))
            )
        )
    ) THEN
        RAISE EXCEPTION 'Survey source outside the captured activity' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER survey_choice_source_owner_guard BEFORE INSERT OR UPDATE ON survey_choice_capture_source
FOR EACH ROW EXECUTE FUNCTION guard_survey_choice_source();

CREATE FUNCTION guard_mapping_survey_catalogue() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.survey_choice_capture_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM survey_choice_capture c
        JOIN analysis_snapshot a ON a.id = NEW.analysis_snapshot_id
        LEFT JOIN analysis_input_baseline b ON b.input_snapshot_id = a.input_snapshot_id
        WHERE c.id = NEW.survey_choice_capture_id AND c.conversation_id = NEW.conversation_id
          AND a.conversation_id = c.conversation_id
          AND c.mapping_input_snapshot_id IN (a.input_snapshot_id, b.baseline_input_snapshot_id)
          AND (NEW.source_survey_aggregate_snapshot_id IS NULL OR EXISTS (
              SELECT FROM survey_aggregate_snapshot original
              WHERE original.id = NEW.source_survey_aggregate_snapshot_id
                AND original.survey_choice_capture_id = c.id
          ))
    ) THEN
        RAISE EXCEPTION 'Survey aggregate outside the captured Mapping inputs' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER mapping_survey_catalogue_guard BEFORE INSERT OR UPDATE ON survey_aggregate_snapshot
FOR EACH ROW EXECUTE FUNCTION guard_mapping_survey_catalogue();

-- Check batches, not each option against an account-link table. The Mapping
-- certificate exists only for an original Closing result, never for a Live one.
CREATE FUNCTION validate_survey_choice_indices() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (
        WITH captures AS (
            SELECT DISTINCT c.id, c.qv_input_snapshot_id, c.mapping_input_snapshot_id
            FROM inserted s JOIN survey_choice_capture c ON c.id = s.capture_id
        ), eligible AS (
            SELECT c.id, b.ballot_index AS participant_index FROM captures c
            JOIN qv_input_snapshot snap ON snap.id = c.qv_input_snapshot_id
            JOIN qv_calculation calc ON calc.id = snap.calculation_id AND calc.input_snapshot_id IS NULL
            JOIN qv_input_ballot b ON b.snapshot_id = snap.id
            UNION ALL
            SELECT c.id, unnest(b.participant_indices) FROM captures c
            JOIN survey_aggregate_snapshot a ON a.survey_choice_capture_id = c.id
            JOIN analysis_survey_choice_capture cert ON cert.survey_aggregate_snapshot_id = a.id
            JOIN analysis_snapshot snap ON snap.id = a.analysis_snapshot_id
            JOIN analysis_input_baseline b ON b.input_snapshot_id = snap.input_snapshot_id
              AND b.baseline_input_snapshot_id = c.mapping_input_snapshot_id
              AND b.baseline_input_snapshot_id = cert.baseline_input_snapshot_id
            WHERE NOT EXISTS (SELECT FROM conversation_view_snapshot v WHERE v.survey_aggregate_snapshot_id = a.id)
        )
        SELECT FROM inserted s WHERE NOT EXISTS (
            SELECT FROM eligible e WHERE e.id = s.capture_id AND e.participant_index = s.participant_index
        )
    ) THEN
        RAISE EXCEPTION 'Survey selection outside the Closing population' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER survey_choice_selection_index_guard AFTER INSERT ON survey_choice_selection
REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION validate_survey_choice_indices();

CREATE FUNCTION reject_survey_choice_rewrite() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'Retained survey choices cannot be rewritten' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER survey_choice_selection_immutable BEFORE UPDATE ON survey_choice_selection
FOR EACH ROW EXECUTE FUNCTION reject_survey_choice_rewrite();
CREATE TRIGGER survey_choice_capture_immutable BEFORE UPDATE ON survey_choice_capture
FOR EACH ROW EXECUTE FUNCTION reject_survey_choice_rewrite();
CREATE TRIGGER survey_choice_source_immutable BEFORE UPDATE ON survey_choice_capture_source
FOR EACH ROW EXECUTE FUNCTION reject_survey_choice_rewrite();

CREATE FUNCTION validate_captured_survey_results() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (
        SELECT FROM inserted r JOIN survey_aggregate_snapshot a ON a.id = r.survey_aggregate_snapshot_id
        JOIN survey_aggregate_question q ON q.id = r.survey_aggregate_question_id
        JOIN survey_aggregate_option o ON o.id = r.survey_aggregate_option_id
        WHERE a.survey_choice_capture_id IS DISTINCT FROM q.capture_id OR o.survey_aggregate_question_id <> q.id
    ) THEN
        RAISE EXCEPTION 'Survey result outside the captured catalogue' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER survey_result_catalogue_guard AFTER INSERT ON survey_aggregate_result
REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION validate_captured_survey_results();
