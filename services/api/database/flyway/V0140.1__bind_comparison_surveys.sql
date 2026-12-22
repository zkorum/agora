-- Mapping and comparisons use different certificates for the numerical baseline.
DROP TRIGGER mapping_survey_catalogue_guard ON survey_aggregate_snapshot;
CREATE TRIGGER mapping_survey_catalogue_guard BEFORE INSERT OR UPDATE ON survey_aggregate_snapshot
FOR EACH ROW WHEN (NEW.analysis_snapshot_id IS NOT NULL)
EXECUTE FUNCTION guard_mapping_survey_catalogue();

CREATE FUNCTION guard_comparison_survey_catalogue() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM survey_choice_capture c
        JOIN ranking_conversation_stats_snapshot s ON s.id = NEW.ranking_stats_snapshot_id
        LEFT JOIN comparison_analysis_close binding ON binding.close_id = s.derived_from_close_id
        JOIN ranking_input_snapshot effective
          ON effective.stats_snapshot_id = coalesce(binding.original_stats_snapshot_id, s.id)
        JOIN comparison_input_baseline b ON b.input_snapshot_id = effective.id
        WHERE c.id = NEW.survey_choice_capture_id AND c.conversation_id = s.conversation_id
          AND s.survey_captured AND effective.sealed_at IS NOT NULL
          AND (
            (s.derived_from_close_id IS NULL AND NEW.source_survey_aggregate_snapshot_id IS NULL
              AND (c.ranking_input_snapshot_id = effective.id OR
                  (s.is_closed AND c.ranking_input_snapshot_id = b.baseline_input_snapshot_id)))
            OR (c.ranking_input_snapshot_id = b.baseline_input_snapshot_id AND EXISTS (
                SELECT FROM survey_aggregate_snapshot original
                WHERE original.id = NEW.source_survey_aggregate_snapshot_id
                  AND original.ranking_stats_snapshot_id = binding.original_stats_snapshot_id
                  AND original.survey_choice_capture_id = c.id
            ))
          )
    ) THEN
        RAISE EXCEPTION 'Survey outside the comparison result inputs' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER comparison_survey_catalogue_guard BEFORE INSERT OR UPDATE ON survey_aggregate_snapshot
FOR EACH ROW WHEN (NEW.ranking_stats_snapshot_id IS NOT NULL)
EXECUTE FUNCTION guard_comparison_survey_catalogue();

CREATE OR REPLACE FUNCTION validate_survey_choice_indices() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (
        WITH captures AS (
            SELECT DISTINCT c.id, c.qv_input_snapshot_id, c.mapping_input_snapshot_id, c.ranking_input_snapshot_id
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
            UNION ALL
            -- Translate only at initial close, while both private input links still exist.
            SELECT c.id, baseline.participant_index FROM captures c
            JOIN survey_aggregate_snapshot a ON a.survey_choice_capture_id = c.id
            JOIN ranking_conversation_stats_snapshot s ON s.id = a.ranking_stats_snapshot_id
            JOIN conversation parent ON parent.id = s.conversation_id
            JOIN ranking_input_snapshot input ON input.stats_snapshot_id = s.id
            JOIN comparison_input_baseline b ON b.input_snapshot_id = input.id
              AND b.baseline_input_snapshot_id = c.ranking_input_snapshot_id
            JOIN ranking_input_participant_eligibility effective ON effective.input_snapshot_id = input.id
            JOIN ranking_input_participant_eligibility baseline ON baseline.input_snapshot_id = c.ranking_input_snapshot_id
              AND baseline.user_id = effective.user_id
            WHERE s.is_closed AND parent.is_closed AND parent.closed_finalized_at IS NULL
              AND s.scoring_input_revision = parent.closing_target_revision
              AND s.derived_from_close_id IS NULL AND NOT EXISTS (
                  SELECT FROM comparison_analysis_close binding WHERE binding.original_stats_snapshot_id = s.id
              )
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
