-- A checkpoint holds a reference to a write-in version, never its text.
-- Analysis holds a shared lock on the disclosure row while saving references.
-- Fence first, then look up references in a fresh statement after any wait.
-- PostgreSQL runs the project fence before revoke_project_write_in by name.
CREATE TRIGGER fence_project_write_in AFTER UPDATE OF write_in_version OR DELETE
ON project_survey_answer FOR EACH ROW WHEN (OLD.write_in_version IS NOT NULL)
EXECUTE FUNCTION fence_export_project_survey();

CREATE FUNCTION revoke_survey_write_in() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_TABLE_NAME = 'survey_answer_option' THEN
        UPDATE conversation_export_disclosure d SET revision = revision + 1
        FROM survey_answer a
        WHERE a.id = OLD.survey_answer_id AND d.conversation_id = a.conversation_id;
    END IF;
    UPDATE survey_export_answer SET write_in_version = NULL
    WHERE write_in_version = OLD.write_in_version;
    RETURN NULL;
END;
$$;

CREATE TRIGGER revoke_project_write_in AFTER UPDATE OF write_in_version OR DELETE
ON project_survey_answer FOR EACH ROW WHEN (OLD.write_in_version IS NOT NULL)
EXECUTE FUNCTION revoke_survey_write_in();
-- Existing selection removal triggers already redact the entire activity row.
CREATE TRIGGER revoke_activity_write_in AFTER UPDATE OF write_in_version
ON survey_answer_option FOR EACH ROW
WHEN (NEW.deleted_at IS NULL AND OLD.write_in_version IS NOT NULL)
EXECUTE FUNCTION revoke_survey_write_in();

-- Project-only responses have no activity survey_response link. Release both
-- kinds of references when the export worker retires the checkpoint.
CREATE FUNCTION unlink_survey_write_ins() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE survey_export_answer SET write_in_version = NULL
    WHERE snapshot_id = OLD.id AND write_in_version IS NOT NULL;
    RETURN NULL;
END;
$$;
CREATE TRIGGER unlink_survey_write_ins AFTER UPDATE OF export_answers_captured
ON survey_aggregate_snapshot FOR EACH ROW
WHEN (OLD.export_answers_captured AND NOT NEW.export_answers_captured)
EXECUTE FUNCTION unlink_survey_write_ins();

CREATE FUNCTION unlink_activity_write_in() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    NEW.write_in_version := NULL;
    RETURN NEW;
END;
$$;
CREATE TRIGGER unlink_activity_write_in BEFORE UPDATE OF response_id
ON survey_export_answer FOR EACH ROW
WHEN (OLD.response_id IS NOT NULL AND NEW.response_id IS NULL)
EXECUTE FUNCTION unlink_activity_write_in();

-- Switching a field off and back on must not resurrect old private text.
CREATE FUNCTION clear_disabled_activity_write_ins() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE survey_answer_option SET write_in = NULL, write_in_version = NULL
    WHERE survey_question_option_id = OLD.id AND write_in_version IS NOT NULL;
    RETURN NULL;
END;
$$;
CREATE TRIGGER clear_disabled_activity_write_ins AFTER UPDATE OF allows_text
ON survey_question_option FOR EACH ROW WHEN (OLD.allows_text AND NOT NEW.allows_text)
EXECUTE FUNCTION clear_disabled_activity_write_ins();

CREATE FUNCTION clear_disabled_project_write_ins() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    WITH enabled AS MATERIALIZED (
        SELECT (q->>'id')::uuid AS question_id, o->>'id' AS option_id
        FROM jsonb_array_elements(NEW.definition->'questions') q,
             jsonb_array_elements(q->'options') o
        WHERE o->>'allowsText' = 'true'
    ), retained AS (
        SELECT a.user_id, a.question_id,
            jsonb_object_agg(item.key, item.value) FILTER (WHERE e.option_id IS NOT NULL) AS remaining
        FROM project_survey_answer a
        CROSS JOIN LATERAL jsonb_each(a.option_text_values) item
        LEFT JOIN enabled e ON e.question_id = a.question_id AND e.option_id = item.key
        WHERE a.project_id = NEW.project_id AND a.write_in_version IS NOT NULL
        GROUP BY a.user_id, a.question_id
    )
    UPDATE project_survey_answer a SET option_text_values = r.remaining,
        write_in_version = CASE WHEN r.remaining IS NOT NULL THEN gen_random_uuid() END
    FROM retained r WHERE a.project_id = NEW.project_id
        AND a.question_id = r.question_id AND a.user_id = r.user_id
        AND a.option_text_values IS DISTINCT FROM r.remaining;
    RETURN NULL;
END;
$$;
CREATE TRIGGER clear_disabled_project_write_ins AFTER INSERT ON project_survey_revision
FOR EACH ROW EXECUTE FUNCTION clear_disabled_project_write_ins();
