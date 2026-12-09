-- Coordinate with the following schema migration: all old writers must be drained.
CREATE TEMP TABLE retired_survey_questions ON COMMIT DROP AS
SELECT id, survey_config_id, conversation_id, current_content_id
FROM survey_question WHERE question_type = 'free_text';

CREATE TEMP TABLE retired_survey_content ON COMMIT DROP AS
SELECT id FROM survey_question_content
WHERE constraints->>'type' = 'free_text'
   OR id IN (SELECT current_content_id FROM retired_survey_questions);

CREATE TEMP TABLE retired_survey_answers ON COMMIT DROP AS
SELECT answer.id FROM survey_answer answer
WHERE answer.survey_question_id IN (SELECT id FROM retired_survey_questions)
   OR ((answer.text_value_html IS NOT NULL OR answer.text_value_plain_text IS NOT NULL)
       AND NOT EXISTS (
           SELECT FROM survey_answer_option choice
           WHERE choice.survey_answer_id = answer.id AND choice.deleted_at IS NULL
       ));

-- Revoke old owner bundles for activities with survey history. An organizer
-- could disable an option's write-in and a participant could clear its text
-- after export; neither leaves enough information to identify that bundle.
-- Storage cleanup consumes this marker; signing stops immediately.
UPDATE conversation_export_object object
SET cleanup_requested_at = now()
FROM conversation_export_artifact artifact
JOIN conversation_export_generation generation ON generation.id = artifact.generation_id
WHERE object.artifact_id = artifact.id AND artifact.audience = 'owner'
  AND object.cleanup_requested_at IS NULL AND object.object_deleted_at IS NULL
  AND generation.conversation_id IN (
      SELECT conversation_id FROM survey_config
  );

-- Stored draft definitions use the same activity survey shape as the API.
-- Leave unrelated draft fields and the remaining questions and options in order.
WITH rewritten AS (
    SELECT draft.id, (
        SELECT jsonb_agg(
            question.value || jsonb_build_object('options', (
                SELECT jsonb_agg(choice.value - 'allowsText' ORDER BY choice.position)
                FROM jsonb_array_elements(question.value->'options')
                    WITH ORDINALITY AS choice(value, position)
            )) ORDER BY question.position
        )
        FROM jsonb_array_elements(draft.content #> '{surveyConfig,questions}')
            WITH ORDINALITY AS question(value, position)
        WHERE question.value->>'questionType' = 'choice'
    ) AS questions
    FROM conversation_draft draft
    WHERE jsonb_typeof(draft.content #> '{surveyConfig,questions}') = 'array'
), changes AS (
    SELECT draft.id, CASE WHEN rewritten.questions IS NULL THEN draft.content - 'surveyConfig'
        ELSE jsonb_set(draft.content, '{surveyConfig,questions}', rewritten.questions)
        END AS content
    FROM rewritten JOIN conversation_draft draft USING (id)
)
UPDATE conversation_draft draft
SET content = changes.content, revision = draft.revision + 1, updated_at = now()
FROM changes WHERE draft.id = changes.id AND draft.content IS DISTINCT FROM changes.content;

-- Use the regular question/config removal markers before removing the retired
-- content so existing export-redaction hooks still see the original links.
UPDATE survey_question question SET current_content_id = NULL, updated_at = now()
FROM retired_survey_questions retired
WHERE question.id = retired.id AND question.current_content_id IS NOT NULL;

CREATE TEMP TABLE changed_survey_configs ON COMMIT DROP AS
SELECT DISTINCT config.id, config.conversation_id
FROM survey_config config JOIN retired_survey_questions retired ON retired.survey_config_id = config.id
WHERE config.deleted_at IS NULL AND retired.current_content_id IS NOT NULL;

-- Also retire legacy configurations whose last written question was already hidden.
UPDATE survey_config config
SET current_revision = config.current_revision + 1, updated_at = now(), deleted_at = now()
WHERE config.deleted_at IS NULL
  AND config.id IN (SELECT survey_config_id FROM retired_survey_questions)
  AND NOT EXISTS (
        SELECT FROM survey_question question
        WHERE question.survey_config_id = config.id AND question.current_content_id IS NOT NULL
  );

-- Bump a surviving form only once, including when it only lost a write-in.
-- Its choices keep their semantic versions and saved selections.
UPDATE survey_config config
SET current_revision = config.current_revision + 1, updated_at = now()
WHERE config.deleted_at IS NULL
  AND (
      config.id IN (SELECT id FROM changed_survey_configs)
      OR EXISTS (
          SELECT FROM survey_question question
          JOIN survey_question_option choice ON choice.survey_question_id = question.id
          WHERE question.survey_config_id = config.id AND question.current_content_id IS NOT NULL
            AND choice.current_content_id IS NOT NULL AND choice.allows_text
      )
  );

DELETE FROM survey_export_answer answer
WHERE answer.answer_id IN (SELECT id FROM retired_survey_answers)
   OR answer.question_content_id IN (SELECT id FROM retired_survey_content)
   OR answer.answer_text IS NOT NULL;

DELETE FROM survey_answer_option selection
USING retired_survey_answers retired WHERE selection.survey_answer_id = retired.id;
DELETE FROM survey_answer answer USING retired_survey_answers retired WHERE answer.id = retired.id;

DELETE FROM content_translation_work work USING retired_survey_content retired
WHERE work.survey_question_content_id = retired.id;
DELETE FROM survey_question_content_translation translation USING retired_survey_content retired
WHERE translation.survey_question_content_id = retired.id;
DELETE FROM survey_question_content content USING retired_survey_content retired
WHERE content.id = retired.id;

-- Old snapshots may contain question-only catalogue rows. Delete only the
-- retired type; frozen choice results and their original identifiers stay intact.
DELETE FROM survey_aggregate_result result USING survey_aggregate_question question
WHERE result.survey_aggregate_question_id = question.id AND question.question_type = 'free_text';
DELETE FROM survey_aggregate_option choice USING survey_aggregate_question question
WHERE choice.survey_aggregate_question_id = question.id AND question.question_type = 'free_text';
DELETE FROM survey_aggregate_question WHERE question_type = 'free_text';

-- A question may have been a choice before being converted to free text. Keep
-- its dormant identity if historical content, options, captured choices or
-- rankings still reference it. It no longer has live content.
DELETE FROM survey_question question USING retired_survey_questions retired
WHERE question.id = retired.id
  AND NOT EXISTS (SELECT FROM survey_question_content content WHERE content.survey_question_id = question.id)
  AND NOT EXISTS (SELECT FROM survey_question_option choice WHERE choice.survey_question_id = question.id)
  AND NOT EXISTS (SELECT FROM survey_aggregate_question captured WHERE captured.survey_question_id = question.id)
  AND NOT EXISTS (SELECT FROM prioritization_ranking_source source WHERE source.activity_question_id = question.id);
UPDATE survey_question SET question_type = 'choice' WHERE question_type = 'free_text';

-- The latest config ID also versions the combined project/activity form.
-- Removing it would let an older cached form supersede the project-only form.
DELETE FROM survey_config config
WHERE config.deleted_at IS NOT NULL
  AND (config.id IN (SELECT survey_config_id FROM retired_survey_questions))
  AND EXISTS (SELECT FROM survey_config newer
      WHERE newer.conversation_id = config.conversation_id AND newer.id > config.id)
  AND NOT EXISTS (SELECT FROM survey_question question WHERE question.survey_config_id = config.id)
  AND NOT EXISTS (SELECT FROM survey_choice_capture_source source WHERE source.survey_config_id = config.id)
  AND NOT EXISTS (SELECT FROM survey_aggregate_snapshot snapshot WHERE snapshot.survey_config_id = config.id);

DELETE FROM survey_response response
WHERE response.conversation_id IN (SELECT conversation_id FROM retired_survey_questions)
  AND NOT EXISTS (SELECT FROM survey_config config
      WHERE config.conversation_id = response.conversation_id AND config.deleted_at IS NULL)
  AND NOT EXISTS (SELECT FROM survey_answer answer WHERE answer.survey_response_id = response.id)
  AND NOT EXISTS (SELECT FROM survey_export_answer saved WHERE saved.response_id = response.id);

-- Refresh live calculations affected by a change in the participation gate.
WITH refreshed AS (
    UPDATE polis_conversation_config config
    SET analysis_data_generation = config.analysis_data_generation + 1
    FROM conversation activity JOIN changed_survey_configs changed ON changed.conversation_id = activity.id
    WHERE activity.polis_config_id = config.id AND activity.current_content_id IS NOT NULL
      AND activity.deleted_at IS NULL AND NOT activity.is_importing
    RETURNING config.id, config.analysis_data_generation
), retargeted AS (
    UPDATE conversation activity SET closing_target_revision = refreshed.analysis_data_generation
    FROM refreshed WHERE activity.polis_config_id = refreshed.id
      AND activity.is_closed AND activity.closed_finalized_at IS NULL
), refreshed_live_closes AS (
    UPDATE conversation_analysis_close close
    SET requested_result_revision = refreshed.analysis_data_generation, selection_revision = close.selection_revision + 1
    FROM refreshed JOIN conversation activity ON activity.polis_config_id = refreshed.id
    WHERE close.conversation_id = activity.id AND close.close_epoch = activity.vote_buffer_epoch
      AND close.source_revision = activity.closing_target_revision AND close.finalized_at = activity.closed_finalized_at
      AND activity.is_closed AND close.selected_input_mode = 'live'
)
INSERT INTO analysis_work_state (conversation_id, opinion_group_spec_id, dirty_since)
SELECT activity.id, spec.id, now()
FROM conversation activity JOIN refreshed ON refreshed.id = activity.polis_config_id
CROSS JOIN (SELECT DISTINCT ON (key) id FROM opinion_group_spec ORDER BY key, version DESC) spec
ON CONFLICT (conversation_id, opinion_group_spec_id, uses_closing_inputs) DO UPDATE
SET dirty_since = COALESCE(analysis_work_state.dirty_since, EXCLUDED.dirty_since);

INSERT INTO qv_stats_refresh (conversation_id)
SELECT activity.id FROM conversation activity
JOIN changed_survey_configs changed ON changed.conversation_id = activity.id
WHERE activity.prioritization_type = 'qv' AND activity.deleted_at IS NULL;

-- Match normal closed-QV refresh: finalized closes advance the live job;
-- draining closes keep the original job and reserve its follow-up.
WITH current_qv_closes AS MATERIALIZED (
    SELECT activity.id, activity.closed_finalized_at, close.id AS close_id
    FROM conversation activity JOIN changed_survey_configs changed ON changed.conversation_id = activity.id
    LEFT JOIN conversation_analysis_close close ON close.conversation_id = activity.id
      AND close.close_epoch = activity.vote_buffer_epoch AND close.source_revision = activity.closing_target_revision
      AND close.finalized_at = activity.closed_finalized_at
    WHERE activity.prioritization_type = 'qv' AND activity.is_closed AND activity.deleted_at IS NULL
), refreshed AS (
    UPDATE qv_calculation_state state SET generation = state.generation + 1
    FROM current_qv_closes close WHERE state.conversation_id = close.id AND close.close_id IS NOT NULL
    RETURNING state.conversation_id, state.generation, close.close_id
), requested AS (
    UPDATE conversation_analysis_close close SET requested_result_revision = refreshed.generation
    FROM refreshed WHERE close.id = refreshed.close_id AND close.selected_input_mode = 'live'
)
INSERT INTO qv_calculation (conversation_id, generation)
SELECT conversation_id, generation FROM refreshed
UNION ALL
SELECT close.id, state.generation + 1
FROM current_qv_closes close JOIN qv_calculation_state state ON state.conversation_id = close.id
WHERE close.close_id IS NULL AND close.closed_finalized_at IS NULL
ON CONFLICT (conversation_id, generation) DO NOTHING;
