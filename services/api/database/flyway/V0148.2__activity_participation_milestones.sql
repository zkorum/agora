SET LOCAL lock_timeout = '5s';

CREATE FUNCTION publish_participation_milestone(activity_id integer, participants integer, baseline boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    threshold integer := participation_milestone(participants);
BEGIN
    IF threshold = 0 OR EXISTS (
        SELECT FROM conversation_inbox WHERE conversation_id = activity_id AND reached_milestone >= threshold
    ) THEN RETURN; END IF;
    INSERT INTO conversation_inbox (conversation_id, reached_milestone, milestone, milestone_at)
    VALUES (activity_id, threshold, CASE WHEN baseline THEN 0 ELSE threshold END,
        CASE WHEN NOT baseline THEN clock_timestamp() END)
    ON CONFLICT (conversation_id) DO UPDATE
    SET reached_milestone = excluded.reached_milestone,
        milestone = CASE WHEN baseline THEN conversation_inbox.milestone ELSE excluded.milestone END,
        milestone_at = coalesce(excluded.milestone_at, conversation_inbox.milestone_at)
    WHERE conversation_inbox.reached_milestone < excluded.reached_milestone;
END;
$$;

CREATE FUNCTION record_participation_milestone() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM publish_participation_milestone(NEW.conversation_id, NEW.participant_count, c.is_importing)
    FROM conversation c WHERE c.id = NEW.conversation_id AND c.deleted_at IS NULL;
    RETURN NULL;
END;
$$;

CREATE TRIGGER inbox_mapping_milestone AFTER INSERT ON conversation_view_snapshot
FOR EACH ROW WHEN (NEW.activated_at IS NOT NULL AND NEW.close_replacement_generation IS NULL AND NEW.participant_count > 0)
EXECUTE FUNCTION record_participation_milestone();

CREATE TRIGGER inbox_mapping_activation AFTER UPDATE OF activated_at ON conversation_view_snapshot
FOR EACH ROW WHEN (OLD.activated_at IS NULL AND NEW.activated_at IS NOT NULL
    AND NEW.close_replacement_generation IS NULL AND NEW.participant_count > 0)
EXECUTE FUNCTION record_participation_milestone();

CREATE TRIGGER inbox_comparison_milestone AFTER INSERT ON ranking_conversation_stats_snapshot
FOR EACH ROW WHEN (NEW.derived_from_close_id IS NULL AND NEW.deleted_at IS NULL AND NEW.participant_count > 0)
EXECUTE FUNCTION record_participation_milestone();

CREATE TRIGGER inbox_qv_initial AFTER INSERT ON qv_live_stats
FOR EACH ROW WHEN (NEW.participant_count > 0) EXECUTE FUNCTION record_participation_milestone();

CREATE TRIGGER inbox_qv_milestone AFTER UPDATE OF participant_count ON qv_live_stats
FOR EACH ROW WHEN (NEW.participant_count > OLD.participant_count)
EXECUTE FUNCTION record_participation_milestone();

CREATE FUNCTION change_gathering_participation(activity_id integer, delta integer, baseline boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    participants integer;
BEGIN
    IF delta < 0 THEN
        UPDATE gathering_stats SET participant_count = participant_count + delta, revision = revision + 1
        WHERE conversation_id = activity_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Missing Gathering statistics'; END IF;
        RETURN;
    END IF;
    INSERT INTO gathering_stats (conversation_id, participant_count) VALUES (activity_id, delta)
    ON CONFLICT (conversation_id) DO UPDATE
    SET participant_count = gathering_stats.participant_count + delta, revision = gathering_stats.revision + 1
    RETURNING participant_count INTO participants;
    IF participation_milestone(participants) > participants - delta THEN
        PERFORM publish_participation_milestone(activity_id, participants, baseline);
    END IF;
END;
$$;

CREATE FUNCTION update_gathering_participation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    was_active boolean := TG_OP <> 'INSERT' AND gathering_response_active(OLD);
    active boolean := TG_OP <> 'DELETE' AND gathering_response_active(NEW);
    author record;
BEGIN
    IF NOT was_active AND NOT active THEN RETURN NULL; END IF;
    IF was_active AND active AND OLD.author_id = NEW.author_id AND OLD.conversation_id = NEW.conversation_id THEN
        RETURN NULL;
    END IF;
    FOR author IN
        SELECT id, is_deleted, auth_restricted_at FROM "user"
        WHERE id IN (OLD.author_id, NEW.author_id) ORDER BY id FOR SHARE
    LOOP
        IF author.is_deleted OR author.auth_restricted_at IS NOT NULL THEN CONTINUE; END IF;
        IF was_active AND author.id = OLD.author_id THEN
            PERFORM change_gathering_participation(OLD.conversation_id, -1, false);
        END IF;
        IF active AND author.id = NEW.author_id THEN
            PERFORM change_gathering_participation(NEW.conversation_id, 1, NEW.source_response_content_id IS NOT NULL);
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE TRIGGER gathering_participation AFTER INSERT OR DELETE OR UPDATE OF
    conversation_id, author_id, current_content_id, deleted_at, account_hidden_at, moderation
ON gathering_response FOR EACH ROW EXECUTE FUNCTION update_gathering_participation();

CREATE FUNCTION update_gathering_author_participation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    activity_id integer;
BEGIN
    FOR activity_id IN
        SELECT r.conversation_id FROM gathering_response r
        WHERE r.author_id = NEW.id AND gathering_response_active(r) ORDER BY r.conversation_id
    LOOP
        PERFORM change_gathering_participation(activity_id,
            CASE WHEN NEW.is_deleted OR NEW.auth_restricted_at IS NOT NULL THEN -1 ELSE 1 END, false);
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE TRIGGER gathering_author_participation AFTER UPDATE OF is_deleted, auth_restricted_at ON "user"
FOR EACH ROW WHEN ((OLD.is_deleted OR OLD.auth_restricted_at IS NOT NULL)
    IS DISTINCT FROM (NEW.is_deleted OR NEW.auth_restricted_at IS NOT NULL))
EXECUTE FUNCTION update_gathering_author_participation();
