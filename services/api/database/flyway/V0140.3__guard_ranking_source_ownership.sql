CREATE OR REPLACE FUNCTION guard_published_ranking_sources() RETURNS trigger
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

    UPDATE prioritization_ranking_option SET ranking_rule = ranking_rule WHERE id = ANY(affected);
    IF EXISTS (SELECT FROM prioritization_ranking_choice WHERE option_id = ANY(affected)) THEN
        RAISE EXCEPTION 'A published ranking option has immutable sources'
            USING ERRCODE = '23514', CONSTRAINT = 'ranking_choice_sources_immutable';
    END IF;
    IF TG_OP <> 'DELETE' THEN
        IF EXISTS (
            SELECT FROM new_sources s
            JOIN survey_question q ON q.id = s.activity_question_id
            JOIN conversation target ON target.id = s.conversation_id
            WHERE q.conversation_id IS DISTINCT FROM target.id AND NOT EXISTS (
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
