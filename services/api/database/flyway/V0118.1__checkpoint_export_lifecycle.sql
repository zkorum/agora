-- A dedicated row lets publication share a short lock with redactions without
-- locking the conversation against votes. Create it before any snapshot can exist.
CREATE FUNCTION initialize_export_disclosure() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    INSERT INTO conversation_export_disclosure (conversation_id) VALUES (NEW.id);
    RETURN NEW;
END;
$$;
CREATE TRIGGER initialize_export_disclosure AFTER INSERT ON conversation
FOR EACH ROW EXECUTE FUNCTION initialize_export_disclosure();
INSERT INTO conversation_export_disclosure (conversation_id) SELECT id FROM conversation
ON CONFLICT DO NOTHING;

-- Both the API and analysis workers publish views. Freeze mutable display
-- metadata at insertion rather than looking up today's project during capture.
CREATE FUNCTION capture_export_activity_metadata() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    SELECT jsonb_build_object('votingPresentation', pc.voting_presentation,
        'project', jsonb_build_object('title', p.title, 'slug', p.slug,
            'credits', coalesce((
                SELECT jsonb_agg(jsonb_build_object('name', coalesce(o.display_name, e.display_name), 'role', a.role)
                    ORDER BY a.role, a.sort_order, a.id)
                FROM project_organization_attribution a
                LEFT JOIN organization o ON o.id = a.organization_id AND o.deleted_at IS NULL
                LEFT JOIN project_external_organization e ON e.id = a.external_organization_id AND e.deleted_at IS NULL
                WHERE a.project_id = p.id AND a.deleted_at IS NULL AND coalesce(o.display_name, e.display_name) IS NOT NULL
            ), '[]'::jsonb)))
    INTO NEW.export_activity_metadata FROM conversation c
    JOIN project p ON p.id = c.project_id
    JOIN polis_conversation_config pc ON pc.id = c.polis_config_id
    WHERE c.id = NEW.conversation_id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER capture_export_activity_metadata BEFORE INSERT ON conversation_view_snapshot
FOR EACH ROW EXECUTE FUNCTION capture_export_activity_metadata();

CREATE FUNCTION redact_checkpoint_disclosure() RETURNS trigger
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
            option_selection_id = NULL, answer_text = NULL, other_text = NULL
        WHERE response_id IN (SELECT id FROM survey_response
            WHERE conversation_id = cid AND participant_id = OLD.user_id);
    ELSIF TG_TABLE_NAME = 'survey_response' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL, answer_text = NULL, other_text = NULL
        WHERE response_id = OLD.id;
    ELSIF TG_TABLE_NAME = 'survey_answer' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL, answer_text = NULL, other_text = NULL
        WHERE answer_id = OLD.id;
    ELSIF TG_TABLE_NAME = 'survey_answer_option' THEN
        IF TG_OP = 'UPDATE' AND NEW.deleted_at IS NULL THEN
            -- Clearing the write-in does not deselect the option.
            UPDATE survey_export_answer SET other_text = NULL WHERE option_selection_id = OLD.id;
        ELSE
            UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
                option_selection_id = NULL, answer_text = NULL, other_text = NULL
            WHERE option_selection_id = OLD.id;
        END IF;
    ELSIF TG_TABLE_NAME = 'survey_config' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL, answer_text = NULL, other_text = NULL
        WHERE snapshot_id IN (SELECT id FROM survey_aggregate_snapshot WHERE survey_config_id = OLD.id)
          AND response_id IS NOT NULL;
    ELSIF TG_TABLE_NAME = 'survey_question' THEN
        IF TG_OP = 'UPDATE' AND NEW.current_content_id IS NULL THEN
            UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
                option_selection_id = NULL, answer_text = NULL, other_text = NULL
            WHERE question_content_id IN (SELECT id FROM survey_question_content WHERE survey_question_id = OLD.id)
              AND response_id IS NOT NULL;
        END IF;
    ELSIF TG_TABLE_NAME = 'survey_question_option' THEN
        IF TG_OP = 'UPDATE' AND NEW.current_content_id IS NOT NULL AND NOT NEW.allows_text THEN
            UPDATE survey_export_answer SET other_text = NULL
            WHERE option_content_id IN (SELECT id FROM survey_question_option_content WHERE survey_question_option_id = OLD.id)
              AND other_text IS NOT NULL;
        ELSIF TG_OP = 'UPDATE' AND NEW.current_content_id IS NULL THEN
            UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
                option_selection_id = NULL, answer_text = NULL, other_text = NULL
            WHERE option_content_id IN (SELECT id FROM survey_question_option_content WHERE survey_question_option_id = OLD.id)
              AND response_id IS NOT NULL;
        END IF;
    ELSIF TG_TABLE_NAME = 'survey_question_content' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL, answer_text = NULL, other_text = NULL
        WHERE question_content_id = OLD.id;
    ELSIF TG_TABLE_NAME = 'survey_question_option_content' THEN
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL,
            option_selection_id = NULL, answer_text = NULL, other_text = NULL
        WHERE option_content_id = OLD.id;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER export_statement_redaction AFTER UPDATE OF current_content_id, author_id
ON opinion FOR EACH ROW WHEN (OLD.current_content_id IS DISTINCT FROM NEW.current_content_id
    OR OLD.author_id IS DISTINCT FROM NEW.author_id) EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_statement_removal BEFORE DELETE ON opinion
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_statement_content_removal BEFORE DELETE ON opinion_content
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_moderation_redaction AFTER INSERT OR UPDATE OR DELETE ON opinion_moderation
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_conversation_redaction AFTER UPDATE OF current_content_id ON conversation
FOR EACH ROW WHEN (NEW.current_content_id IS NULL) EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_participant_redaction AFTER UPDATE OF user_id ON conversation_participant
FOR EACH ROW WHEN (OLD.user_id IS DISTINCT FROM NEW.user_id) EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_participant_removal BEFORE DELETE ON conversation_participant
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_question_redaction AFTER UPDATE OF current_content_id, is_public_aggregate_suppression_enabled
    OR DELETE ON survey_question FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_option_redaction AFTER UPDATE OF current_content_id, allows_text
    OR DELETE ON survey_question_option FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_config_removal AFTER UPDATE OF deleted_at ON survey_config
FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_question_content_removal BEFORE DELETE ON survey_question_content
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_option_content_removal BEFORE DELETE ON survey_question_option_content
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_survey_withdrawal AFTER UPDATE OF withdrawn_at ON survey_response
FOR EACH ROW WHEN (NEW.withdrawn_at IS NOT NULL) EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_response_removal BEFORE DELETE ON survey_response
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_answer_clear AFTER UPDATE ON survey_answer
FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL OR
    (OLD.text_value_html IS NOT NULL AND NEW.text_value_html IS NULL) OR
    (NULLIF(OLD.text_value_plain_text, '') IS NOT NULL AND COALESCE(NEW.text_value_plain_text, '') = ''))
EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_answer_removal BEFORE DELETE ON survey_answer
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_selection_clear AFTER UPDATE ON survey_answer_option
FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL OR
    (OLD.text_value_plain_text IS NOT NULL AND COALESCE(NEW.text_value_plain_text, '') = ''))
EXECUTE FUNCTION redact_checkpoint_disclosure();
CREATE TRIGGER export_selection_removal BEFORE DELETE ON survey_answer_option
FOR EACH ROW EXECUTE FUNCTION redact_checkpoint_disclosure();

CREATE FUNCTION revoke_checkpoint_vote_source() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    vid integer;
    erased_revision_id integer;
    cid integer;
BEGIN
    IF TG_TABLE_NAME = 'vote_content' THEN
        vid := OLD.vote_id;
        erased_revision_id := OLD.id;
    ELSE
        vid := OLD.id;
    END IF;
    SELECT o.conversation_id INTO cid FROM vote v JOIN opinion o ON o.id = v.opinion_id WHERE v.id = vid;
    -- If analysis is committing new links, wait before looking them up.
    UPDATE conversation_export_disclosure SET revision = revision + 1 WHERE conversation_id = cid;
    IF TG_TABLE_NAME = 'vote' AND TG_OP = 'UPDATE' THEN
        IF (OLD.author_id, OLD.participant_id) IS DISTINCT FROM (NEW.author_id, NEW.participant_id)
            AND NEW.current_content_id IS NOT NULL THEN
            UPDATE analysis_export_vote_source e SET revision_id = NULL FROM vote_content c
            WHERE c.vote_id = vid AND e.revision_id = c.id;
            RETURN NEW;
        END IF;
    END IF;
    UPDATE analysis_input_snapshot i SET export_votes_revoked_at = now()
    WHERE i.conversation_id = cid AND i.export_votes_revoked_at IS NULL AND i.id IN (
        SELECT e.input_snapshot_id FROM analysis_export_vote_source e
        JOIN vote_content c ON c.id = e.revision_id
        WHERE c.vote_id = vid AND (erased_revision_id IS NULL OR c.id = erased_revision_id)
    );
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER export_vote_withdrawal AFTER UPDATE OF current_content_id, author_id, participant_id ON vote
FOR EACH ROW WHEN ((OLD.current_content_id IS NOT NULL AND NEW.current_content_id IS NULL)
    OR (OLD.author_id, OLD.participant_id) IS DISTINCT FROM (NEW.author_id, NEW.participant_id))
EXECUTE FUNCTION revoke_checkpoint_vote_source();
CREATE TRIGGER export_vote_removal BEFORE DELETE ON vote
FOR EACH ROW EXECUTE FUNCTION revoke_checkpoint_vote_source();
CREATE TRIGGER export_vote_content_removal BEFORE DELETE ON vote_content
FOR EACH ROW EXECUTE FUNCTION revoke_checkpoint_vote_source();

CREATE FUNCTION redact_export_account() RETURNS trigger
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
        UPDATE survey_export_answer SET response_id = NULL, answer_id = NULL, option_selection_id = NULL,
            answer_text = NULL, other_text = NULL
        WHERE response_id IN (SELECT id FROM survey_response WHERE participant_id = OLD.id);
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER export_account_redaction AFTER UPDATE OF is_deleted ON "user"
FOR EACH ROW WHEN (NEW.is_deleted IS DISTINCT FROM OLD.is_deleted) EXECUTE FUNCTION redact_export_account();
CREATE TRIGGER export_account_removal BEFORE DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION redact_export_account();

CREATE FUNCTION schedule_export_pruning() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    cid integer;
BEGIN
    IF TG_TABLE_NAME = 'conversation' THEN cid := NEW.id;
    ELSIF TG_OP = 'DELETE' THEN cid := OLD.conversation_id;
    ELSE cid := NEW.conversation_id;
    END IF;
    -- Take the lock even if pruning is already due. A concurrent pruner may
    -- have finished reading the old set of pins and be about to clear the date.
    UPDATE conversation_export_disclosure SET prune_after = coalesce(prune_after, now())
    WHERE conversation_id = cid;
    RETURN NULL;
END;
$$;
CREATE TRIGGER schedule_prune_after_view AFTER INSERT OR UPDATE OF activated_at, export_revoked_at
    OR DELETE ON conversation_view_snapshot FOR EACH ROW EXECUTE FUNCTION schedule_export_pruning();
CREATE TRIGGER schedule_prune_after_conversation_removal AFTER UPDATE OF current_content_id ON conversation
FOR EACH ROW WHEN (NEW.current_content_id IS NULL) EXECUTE FUNCTION schedule_export_pruning();
CREATE TRIGGER schedule_prune_after_export AFTER UPDATE OF status ON conversation_export_generation
FOR EACH ROW WHEN (NEW.status IN ('completed','failed') AND NEW.format IS NOT NULL)
EXECUTE FUNCTION schedule_export_pruning();
CREATE TRIGGER schedule_prune_after_request_removal AFTER UPDATE OF deleted_at OR DELETE
    ON conversation_export_request FOR EACH ROW EXECUTE FUNCTION schedule_export_pruning();

-- Resolve a closing request in the same commit that finalizes its epoch. A
-- subsequent reopen must not change its pin, even if the worker has been offline.
CREATE FUNCTION pin_waiting_closing_exports() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE conversation_export_generation SET view_snapshot_id = (
        SELECT v.id FROM conversation_view_snapshot v
        JOIN conversation_view_snapshot_checkpoint_reason r ON r.conversation_view_snapshot_id = v.id
        JOIN analysis_snapshot a ON a.id = v.analysis_snapshot_id
        WHERE v.conversation_id = NEW.id AND v.activated_at IS NOT NULL
          AND a.data_generation = NEW.closing_target_revision AND r.reason = 'conversation_closed'
        ORDER BY v.created_at DESC, v.id DESC LIMIT 1
    ), snapshot_pinned = true, waiting_closing_epoch = NULL, next_attempt_at = now()
    WHERE conversation_id = NEW.id AND waiting_closing_epoch = NEW.vote_buffer_epoch AND status = 'queued';
    RETURN NULL;
END;
$$;
CREATE TRIGGER pin_waiting_closing_exports AFTER UPDATE OF closed_finalized_at ON conversation
FOR EACH ROW WHEN (OLD.closed_finalized_at IS NULL AND NEW.closed_finalized_at IS NOT NULL)
EXECUTE FUNCTION pin_waiting_closing_exports();

CREATE FUNCTION cancel_unfinalized_export_epoch() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE conversation_export_generation SET snapshot_pinned = true, waiting_closing_epoch = NULL,
        next_attempt_at = now() WHERE conversation_id = NEW.id AND status = 'queued'
        AND waiting_closing_epoch = OLD.vote_buffer_epoch;
    RETURN NULL;
END;
$$;
CREATE TRIGGER cancel_unfinalized_export_epoch AFTER UPDATE OF vote_buffer_epoch ON conversation
FOR EACH ROW WHEN (OLD.vote_buffer_epoch IS DISTINCT FROM NEW.vote_buffer_epoch)
EXECUTE FUNCTION cancel_unfinalized_export_epoch();

-- Reclaim disclosure data one dirty conversation per transaction. Keep the
-- numerical history. Keep pending analysis and every nonterminal export pin.
CREATE FUNCTION prune_one_export_conversation() RETURNS boolean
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
    SELECT current_content_id IS NULL INTO removed FROM conversation WHERE id = cid;
    SELECT max(a.id), max(a.data_generation) INTO newest_analysis, newest_generation
    FROM analysis_snapshot a WHERE a.conversation_id = cid;
    WITH latest AS (
        SELECT id FROM conversation_view_snapshot
        WHERE conversation_id = cid AND activated_at IS NOT NULL AND analysis_snapshot_id IS NOT NULL
        ORDER BY created_at DESC, id DESC LIMIT 1
    ), closing AS (
        SELECT v.id FROM conversation_view_snapshot v
        JOIN conversation_view_snapshot_checkpoint_reason r ON r.conversation_view_snapshot_id = v.id
        JOIN conversation c ON c.id = v.conversation_id AND c.is_closed
        WHERE v.conversation_id = cid AND r.reason = 'conversation_closed'
        ORDER BY v.created_at DESC, v.id DESC LIMIT 1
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
           coalesce(array_agg(DISTINCT v.survey_aggregate_snapshot_id)
             FILTER (WHERE v.survey_aggregate_snapshot_id IS NOT NULL), '{}')
      INTO kept_inputs, kept_surveys
    FROM kept_views k JOIN conversation_view_snapshot v ON v.id = k.id
    JOIN analysis_snapshot a ON a.id = v.analysis_snapshot_id
    WHERE NOT removed AND v.export_revoked_at IS NULL;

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
    UPDATE survey_export_answer SET answer_id = NULL, response_id = NULL, option_selection_id = NULL,
        other_text = NULL, answer_text = NULL WHERE id IN (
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
