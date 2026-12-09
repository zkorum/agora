-- V0120 creates the ranking tables and their per-revision unique constraint.
-- Source identities are scoped to a revision, independent of order, question
-- semantic version, label, default and the Mapping's current group count.
CREATE FUNCTION set_ranking_choice_source_key() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- Both this trigger and the source guard write the same option row.
    -- A racing writer either observes the seal or retries at stricter isolation.
    UPDATE prioritization_ranking_option SET ranking_rule = ranking_rule
    WHERE id = NEW.option_id AND conversation_id = NEW.conversation_id;

    SELECT encode(sha256(convert_to(string_agg(identity, ',' ORDER BY identity COLLATE "C"), 'UTF8')), 'hex')
    INTO NEW.source_set_key
    FROM (
        SELECT CASE
            WHEN project_question_id IS NOT NULL THEN 'p:' || project_id || ':' || project_question_id
            WHEN activity_question_id IS NOT NULL THEN 'a:' || activity_question_id
            ELSE 'm:' || mapping_conversation_id
        END AS identity
        FROM prioritization_ranking_source
        WHERE option_id = NEW.option_id AND conversation_id = NEW.conversation_id
    ) AS sources;

    IF NEW.source_set_key IS NULL THEN
        RAISE EXCEPTION 'A ranking option requires at least one source'
            USING ERRCODE = '23514', CONSTRAINT = 'ranking_choice_requires_sources';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ranking_choice_set_source_key
BEFORE INSERT OR UPDATE OF option_id, conversation_id, source_set_key ON prioritization_ranking_choice
FOR EACH ROW EXECUTE FUNCTION set_ranking_choice_source_key();

CREATE FUNCTION guard_published_ranking_sources() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    affected uuid[];
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT array_agg(DISTINCT option_id) INTO affected FROM new_sources;
    ELSIF TG_OP = 'DELETE' THEN
        SELECT array_agg(DISTINCT option_id) INTO affected FROM old_sources;
    ELSE
        SELECT array_agg(option_id) INTO affected
        FROM (SELECT option_id FROM old_sources UNION SELECT option_id FROM new_sources) AS changed;
    END IF;

    -- Once per affected option per statement, even for a bulk source insert.
    UPDATE prioritization_ranking_option SET ranking_rule = ranking_rule WHERE id = ANY(affected);
    IF EXISTS (SELECT FROM prioritization_ranking_choice WHERE option_id = ANY(affected)) THEN
        RAISE EXCEPTION 'A published ranking option has immutable sources'
            USING ERRCODE = '23514', CONSTRAINT = 'ranking_choice_sources_immutable';
    END IF;
    -- Question IDs are global. A cross-activity choice must belong to the
    -- follow-up's linked Mapping, independently of any opinion-group source.
    IF TG_OP <> 'DELETE' THEN
        IF EXISTS (
            SELECT FROM new_sources s
            JOIN survey_question q ON q.id = s.activity_question_id
            JOIN conversation target ON target.id = s.conversation_id
            WHERE q.conversation_id <> target.id AND NOT EXISTS (
                SELECT FROM conversation_link link
                JOIN conversation mapping ON mapping.id = link.source_conversation_id
                WHERE link.target_conversation_id = target.id
                  AND mapping.id = q.conversation_id
                  AND mapping.project_id = target.project_id
                  AND mapping.conversation_type = 'polis'
                  AND mapping.deleted_at IS NULL AND mapping.current_content_id IS NOT NULL
                  AND NOT mapping.is_importing
            )
        ) THEN
            RAISE EXCEPTION 'Question is outside the ranking activity and its linked Mapping'
                USING ERRCODE = '23514', CONSTRAINT = 'ranking_source_activity_question_scope';
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER ranking_sources_insert_guard AFTER INSERT ON prioritization_ranking_source
REFERENCING NEW TABLE AS new_sources FOR EACH STATEMENT EXECUTE FUNCTION guard_published_ranking_sources();
CREATE TRIGGER ranking_sources_update_guard AFTER UPDATE ON prioritization_ranking_source
REFERENCING OLD TABLE AS old_sources NEW TABLE AS new_sources FOR EACH STATEMENT EXECUTE FUNCTION guard_published_ranking_sources();
CREATE TRIGGER ranking_sources_delete_guard AFTER DELETE ON prioritization_ranking_source
REFERENCING OLD TABLE AS old_sources FOR EACH STATEMENT EXECUTE FUNCTION guard_published_ranking_sources();
