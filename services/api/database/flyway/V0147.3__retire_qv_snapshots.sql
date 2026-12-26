SET LOCAL lock_timeout = '5s';

LOCK TABLE conversation, conversation_analysis_close, qv_calculation_state,
    qv_calculation, qv_input_snapshot, qv_plural_batch, survey_choice_capture,
    survey_aggregate_snapshot IN SHARE ROW EXCLUSIVE MODE;

UPDATE qv_calculation_state state
SET generation = closing.generation, current_calculation_id = closing.id
FROM conversation activity
JOIN qv_calculation closing ON closing.conversation_id = activity.id
    AND closing.generation = activity.closing_target_revision
    AND closing.status = 'ready'
WHERE state.conversation_id = activity.id
    AND activity.prioritization_type = 'qv'
    AND activity.is_closed AND activity.closed_finalized_at IS NOT NULL
    AND (state.generation, state.current_calculation_id)
        IS DISTINCT FROM (closing.generation, closing.id);

CREATE TEMP TABLE retired_qv_calculation ON COMMIT DROP AS
SELECT calc.id, snap.id AS snapshot_id
FROM qv_calculation calc
JOIN conversation activity ON activity.id = calc.conversation_id
JOIN qv_calculation_state state ON state.conversation_id = activity.id
LEFT JOIN qv_input_snapshot snap ON snap.calculation_id = calc.id
WHERE activity.prioritization_type = 'qv'
    AND calc.generation IS DISTINCT FROM activity.closing_target_revision
    AND NOT (activity.is_closed AND calc.generation = state.generation)
    AND NOT (activity.is_closed AND activity.closed_finalized_at IS NOT NULL
        AND calc.id IS NOT DISTINCT FROM state.current_calculation_id)
    AND NOT EXISTS (
        SELECT FROM conversation_analysis_close binding
        WHERE binding.conversation_id = activity.id
            AND calc.generation IN (binding.source_revision, binding.served_result_revision)
    )
    AND NOT EXISTS (SELECT FROM qv_plural_batch batch WHERE batch.snapshot_id = snap.id)
    AND NOT EXISTS (
        SELECT FROM survey_choice_capture capture
        JOIN survey_aggregate_snapshot aggregate ON aggregate.survey_choice_capture_id = capture.id
        WHERE capture.qv_input_snapshot_id = snap.id
    );

UPDATE qv_calculation_state state
SET current_calculation_id = NULL
FROM retired_qv_calculation retired
WHERE state.current_calculation_id = retired.id;

DELETE FROM survey_aggregate_option choice
USING survey_aggregate_question question, survey_choice_capture capture, retired_qv_calculation retired
WHERE choice.survey_aggregate_question_id = question.id
    AND question.capture_id = capture.id
    AND capture.qv_input_snapshot_id = retired.snapshot_id;

DELETE FROM survey_choice_capture capture
USING retired_qv_calculation retired
WHERE capture.qv_input_snapshot_id = retired.snapshot_id;

DELETE FROM qv_result_item item USING retired_qv_calculation retired
WHERE item.snapshot_id = retired.snapshot_id;

DELETE FROM qv_input_allocation allocation USING retired_qv_calculation retired
WHERE allocation.snapshot_id = retired.snapshot_id;

DELETE FROM qv_input_ballot_eligibility eligibility USING retired_qv_calculation retired
WHERE eligibility.snapshot_id = retired.snapshot_id;

DELETE FROM qv_input_ballot ballot USING retired_qv_calculation retired
WHERE ballot.snapshot_id = retired.snapshot_id;

DELETE FROM qv_input_item item USING retired_qv_calculation retired
WHERE item.snapshot_id = retired.snapshot_id;

UPDATE qv_calculation calc
SET input_snapshot_id = NULL, status = 'failed', ready_at = NULL,
    lease_token = NULL, lease_expires_at = NULL
FROM retired_qv_calculation retired
WHERE calc.id = retired.id AND calc.input_snapshot_id IS NOT NULL;

DELETE FROM qv_input_snapshot snap USING retired_qv_calculation retired
WHERE snap.id = retired.snapshot_id;

DELETE FROM qv_calculation calc USING retired_qv_calculation retired
WHERE calc.id = retired.id;

DO $$
BEGIN
    IF EXISTS (
        SELECT FROM qv_calculation_state state
        JOIN qv_calculation calc ON calc.conversation_id = state.conversation_id
        WHERE calc.generation > state.generation
    ) THEN
        RAISE EXCEPTION 'Review retained QV calculations above the lifecycle generation before reopening';
    END IF;
END;
$$;
