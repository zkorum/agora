CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_answer()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND
       (OLD.survey_response_id, OLD.conversation_id, OLD.survey_question_id,
        OLD.answered_question_semantic_version, OLD.deleted_at)
        IS NOT DISTINCT FROM
       (NEW.survey_response_id, NEW.conversation_id, NEW.survey_question_id,
        NEW.answered_question_semantic_version, NEW.deleted_at) THEN
        RETURN NEW;
    END IF;
    PERFORM mark_ranking_scoring_input_dirty(response.conversation_id)
    FROM survey_response response
    WHERE response.id IN (NEW.survey_response_id, OLD.survey_response_id);
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;
