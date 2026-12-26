SET LOCAL lock_timeout = '5s';

LOCK TABLE conversation, polis_conversation_config, analysis_work_state,
    conversation_view_snapshot, conversation_view_snapshot_checkpoint_reason,
    conversation_analysis_close, polis_analysis_close, polis_analysis_close_generation,
    conversation_export_generation, qv_plural_mapping_input, qv_plural_result,
    analysis_snapshot, analysis_snapshot_result, analysis_snapshot_opinion,
    opinion_group_candidate, opinion_group, opinion_group_user,
    opinion_group_candidate_description_locale_request, opinion_group_lineage_description_work,
    opinion_group_candidate_opinion_metrics, opinion_group_candidate_assessment,
    opinion_group_opinion_stats, survey_aggregate_snapshot, survey_aggregate_result,
    survey_aggregate_question, survey_aggregate_option, survey_choice_capture,
    survey_choice_capture_source, survey_choice_selection, analysis_survey_choice_capture,
    analysis_input_snapshot, analysis_input_baseline, analysis_input_participant_eligibility,
    analysis_export_vote_source, survey_export_answer
IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE mapping_plural_sources ON COMMIT DROP AS
SELECT DISTINCT (source->>'viewId')::integer AS view_id,
                (source->>'candidateId')::integer AS candidate_id
FROM qv_plural_result
CROSS JOIN LATERAL jsonb_array_elements(source_versions) source
WHERE source->>'kind' = 'mapping';

CREATE TEMP TABLE mapping_protected_analysis ON COMMIT DROP AS
WITH protected_candidate AS (
    SELECT candidate_id FROM qv_plural_mapping_input
    UNION ALL SELECT candidate_id FROM mapping_plural_sources
    UNION ALL SELECT source_candidate_id FROM opinion_group_lineage_description_work
        WHERE lease_expires_at >= CURRENT_TIMESTAMP
    UNION ALL SELECT max(candidate_id) FROM opinion_group WHERE lineage_id IS NOT NULL GROUP BY scope_id
)
SELECT r.analysis_snapshot_id AS id
FROM protected_candidate p
JOIN opinion_group_candidate c ON c.id = p.candidate_id
JOIN analysis_snapshot_result r ON r.id = c.snapshot_result_id
UNION
SELECT persisted_analysis_snapshot_id FROM analysis_work_state WHERE persisted_analysis_snapshot_id IS NOT NULL
UNION
SELECT a.id FROM analysis_snapshot a
JOIN polis_analysis_close_generation g ON g.input_snapshot_id = a.input_snapshot_id
UNION
SELECT a.id FROM analysis_snapshot a
JOIN conversation_analysis_close b ON b.conversation_id = a.conversation_id
WHERE a.data_generation IN (b.source_revision, b.served_result_revision)
UNION
SELECT s.analysis_snapshot_id FROM survey_aggregate_snapshot s
JOIN survey_aggregate_snapshot replacement ON replacement.source_survey_aggregate_snapshot_id = s.id;

CREATE TEMP TABLE retired_mapping_view ON COMMIT DROP AS
WITH published AS (
    SELECT v.id, v.analysis_snapshot_id, v.conversation_id, a.data_generation,
           row_number() OVER chronological AS position,
           count(*) OVER scope AS total,
           max(v.id) OVER scope AS newest_id,
           first_value(v.id) OVER (
               PARTITION BY v.conversation_id, v.opinion_group_spec_id, v.is_closed
               ORDER BY v.created_at DESC, v.id DESC
           ) AS latest_for_state
    FROM conversation_view_snapshot v
    JOIN analysis_snapshot a ON a.id = v.analysis_snapshot_id AND a.conversation_id = v.conversation_id
    JOIN analysis_snapshot_result r ON r.analysis_snapshot_id = a.id
        AND r.conversation_id = v.conversation_id AND r.opinion_group_spec_id = v.opinion_group_spec_id
    WHERE v.activated_at IS NOT NULL AND v.close_replacement_generation IS NULL
    WINDOW scope AS (PARTITION BY v.conversation_id, v.opinion_group_spec_id),
           chronological AS (scope ORDER BY v.created_at, v.id)
)
SELECT v.id, v.analysis_snapshot_id
FROM published v
JOIN conversation c ON c.id = v.conversation_id
WHERE c.conversation_type = 'polis' AND NOT c.is_importing
  AND (NOT c.is_closed OR c.closed_finalized_at IS NOT NULL)
  AND v.data_generation IS DISTINCT FROM c.closing_target_revision
  AND v.position > 1 AND v.position < v.total
  AND v.id <> v.newest_id AND v.id <> v.latest_for_state
  AND NOT EXISTS (SELECT FROM analysis_work_state w WHERE w.conversation_id = c.id AND w.running_data_generation IS NOT NULL)
  AND NOT EXISTS (SELECT FROM mapping_protected_analysis p WHERE p.id = v.analysis_snapshot_id)
  AND NOT EXISTS (SELECT FROM conversation_view_snapshot_checkpoint_reason r WHERE r.conversation_view_snapshot_id = v.id)
  AND NOT EXISTS (SELECT FROM polis_analysis_close b WHERE b.original_view_snapshot_id = v.id)
  AND NOT EXISTS (SELECT FROM conversation_export_generation e WHERE e.view_snapshot_id = v.id)
  AND NOT EXISTS (SELECT FROM qv_plural_mapping_input p WHERE p.view_snapshot_id = v.id)
  AND NOT EXISTS (SELECT FROM mapping_plural_sources p WHERE p.view_id = v.id);

ANALYZE retired_mapping_view;

DELETE FROM conversation_view_snapshot v USING retired_mapping_view d WHERE v.id = d.id;

CREATE TEMP TABLE retired_mapping_analysis ON COMMIT DROP AS
SELECT a.id, a.input_snapshot_id, s.id AS survey_id, s.survey_choice_capture_id AS capture_id
FROM analysis_snapshot a
LEFT JOIN survey_aggregate_snapshot s ON s.analysis_snapshot_id = a.id
WHERE a.id IN (SELECT analysis_snapshot_id FROM retired_mapping_view)
  AND NOT EXISTS (SELECT FROM conversation_view_snapshot v WHERE v.analysis_snapshot_id = a.id)
  AND NOT EXISTS (SELECT FROM conversation_view_snapshot v WHERE v.survey_aggregate_snapshot_id = s.id)
  AND s.source_survey_aggregate_snapshot_id IS NULL;

ANALYZE retired_mapping_analysis;

CREATE TEMP TABLE retired_mapping_candidate ON COMMIT DROP AS
SELECT c.id FROM opinion_group_candidate c
JOIN analysis_snapshot_result r ON r.id = c.snapshot_result_id
JOIN retired_mapping_analysis a ON a.id = r.analysis_snapshot_id;

ANALYZE retired_mapping_candidate;

CREATE TEMP TABLE retired_mapping_group ON COMMIT DROP AS
SELECT id FROM opinion_group WHERE candidate_id IN (SELECT id FROM retired_mapping_candidate);

ANALYZE retired_mapping_group;

DELETE FROM survey_aggregate_result WHERE survey_aggregate_snapshot_id IN (SELECT survey_id FROM retired_mapping_analysis);
DELETE FROM analysis_survey_choice_capture WHERE survey_aggregate_snapshot_id IN (SELECT survey_id FROM retired_mapping_analysis);
DELETE FROM survey_aggregate_option WHERE survey_aggregate_question_id IN (
    SELECT id FROM survey_aggregate_question WHERE survey_aggregate_snapshot_id IN (SELECT survey_id FROM retired_mapping_analysis)
);
DELETE FROM survey_aggregate_question WHERE survey_aggregate_snapshot_id IN (SELECT survey_id FROM retired_mapping_analysis);
DELETE FROM survey_aggregate_snapshot WHERE id IN (SELECT survey_id FROM retired_mapping_analysis);

CREATE TEMP TABLE retired_mapping_capture ON COMMIT DROP AS
SELECT c.id FROM survey_choice_capture c
WHERE c.id IN (SELECT capture_id FROM retired_mapping_analysis)
  AND c.mapping_input_snapshot_id IS NOT NULL
  AND NOT EXISTS (SELECT FROM survey_aggregate_snapshot s WHERE s.survey_choice_capture_id = c.id);

DELETE FROM survey_aggregate_option WHERE survey_aggregate_question_id IN (
    SELECT id FROM survey_aggregate_question WHERE capture_id IN (SELECT id FROM retired_mapping_capture)
);
DELETE FROM survey_choice_capture WHERE id IN (SELECT id FROM retired_mapping_capture);

DELETE FROM opinion_group_candidate_description_locale_request
WHERE candidate_id IN (SELECT id FROM retired_mapping_candidate);
DELETE FROM opinion_group_lineage_description_work
WHERE source_candidate_id IN (SELECT id FROM retired_mapping_candidate);

DELETE FROM opinion_group_user WHERE group_id IN (SELECT id FROM retired_mapping_group);
DELETE FROM opinion_group_opinion_stats WHERE group_id IN (SELECT id FROM retired_mapping_group);
DELETE FROM opinion_group WHERE id IN (SELECT id FROM retired_mapping_group);
DELETE FROM opinion_group_candidate_opinion_metrics WHERE candidate_id IN (SELECT id FROM retired_mapping_candidate);
DELETE FROM opinion_group_candidate_assessment WHERE candidate_id IN (SELECT id FROM retired_mapping_candidate);
DELETE FROM opinion_group_candidate WHERE id IN (SELECT id FROM retired_mapping_candidate);
DELETE FROM analysis_snapshot_opinion WHERE analysis_snapshot_id IN (SELECT id FROM retired_mapping_analysis);
DELETE FROM analysis_snapshot_result WHERE analysis_snapshot_id IN (SELECT id FROM retired_mapping_analysis);
DELETE FROM analysis_snapshot WHERE id IN (SELECT id FROM retired_mapping_analysis);

CREATE TEMP TABLE retired_mapping_input ON COMMIT DROP AS
WITH affected AS (
    SELECT input_snapshot_id FROM retired_mapping_analysis
    UNION
    SELECT baseline_input_snapshot_id FROM analysis_input_baseline
    WHERE input_snapshot_id IN (SELECT input_snapshot_id FROM retired_mapping_analysis)
)
SELECT i.id FROM affected d
JOIN analysis_input_snapshot i ON i.id = d.input_snapshot_id
JOIN conversation c ON c.id = i.conversation_id
JOIN polis_conversation_config config ON config.id = c.polis_config_id
WHERE i.data_generation < config.analysis_data_generation
  AND NOT EXISTS (SELECT FROM analysis_snapshot a WHERE a.input_snapshot_id = i.id)
  AND NOT EXISTS (SELECT FROM polis_analysis_close_generation g WHERE g.input_snapshot_id = i.id)
  AND NOT EXISTS (SELECT FROM analysis_survey_choice_capture s WHERE s.baseline_input_snapshot_id = i.id)
  AND NOT EXISTS (SELECT FROM survey_choice_capture s WHERE s.mapping_input_snapshot_id = i.id);

DELETE FROM analysis_input_baseline b
WHERE b.input_snapshot_id IN (SELECT id FROM retired_mapping_input)
  AND b.input_snapshot_id <> b.baseline_input_snapshot_id;

DELETE FROM retired_mapping_input i WHERE EXISTS (
    SELECT FROM analysis_input_baseline b
    WHERE b.baseline_input_snapshot_id = i.id AND b.input_snapshot_id <> i.id
);

DELETE FROM analysis_input_baseline WHERE input_snapshot_id IN (SELECT id FROM retired_mapping_input);
DELETE FROM analysis_input_participant_eligibility WHERE input_snapshot_id IN (SELECT id FROM retired_mapping_input);
DELETE FROM analysis_input_snapshot WHERE id IN (SELECT id FROM retired_mapping_input);
