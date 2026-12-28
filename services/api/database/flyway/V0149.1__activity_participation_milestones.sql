INSERT INTO conversation_inbox (conversation_id, participant_peak, gathering_participants)
SELECT conversation_id, max(participants), max(gathering_count)
FROM (
    SELECT conversation_id, participant_count AS participants, 0 AS gathering_count
    FROM conversation_view_snapshot WHERE activated_at IS NOT NULL
    UNION ALL
    SELECT conversation_id, participant_count, 0 FROM ranking_conversation_stats_snapshot
    UNION ALL
    SELECT c.id, r.participant_count, 0 FROM conversation c
    JOIN ranking_conversation_config r ON c.ranking_config_id = r.id
    UNION ALL
    SELECT conversation_id, participant_count, 0 FROM qv_live_stats
    UNION ALL
    SELECT conversation_id, count(*)::integer, count(*)::integer FROM gathering_response
    WHERE author_id IS NOT NULL AND current_content_id IS NOT NULL AND deleted_at IS NULL
      AND account_hidden_at IS NULL AND moderation IS NULL
    GROUP BY conversation_id
) AS counts
GROUP BY conversation_id
ON CONFLICT (conversation_id) DO UPDATE
SET participant_peak = greatest(conversation_inbox.participant_peak, excluded.participant_peak),
    gathering_participants = excluded.gathering_participants;

CREATE FUNCTION record_participation_milestone() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    activity_id integer;
    participants integer;
    threshold integer;
    baseline boolean;
    delta integer;
BEGIN
    IF TG_TABLE_NAME = 'gathering_response' THEN
        activity_id := NEW.conversation_id;
        delta := (NEW.author_id IS NOT NULL AND NEW.current_content_id IS NOT NULL
            AND NEW.deleted_at IS NULL AND NEW.account_hidden_at IS NULL AND NEW.moderation IS NULL)::integer;
        IF TG_OP = 'UPDATE' THEN
            delta := delta - (OLD.author_id IS NOT NULL AND OLD.current_content_id IS NOT NULL
                AND OLD.deleted_at IS NULL AND OLD.account_hidden_at IS NULL AND OLD.moderation IS NULL)::integer;
        END IF;
        IF delta = 0 THEN RETURN NEW; END IF;
        INSERT INTO conversation_inbox (conversation_id, gathering_participants)
        VALUES (activity_id, greatest(0, delta))
        ON CONFLICT (conversation_id) DO UPDATE
        SET gathering_participants = greatest(0, conversation_inbox.gathering_participants + delta)
        RETURNING gathering_participants INTO participants;
        IF delta < 0 THEN RETURN NEW; END IF;
        baseline := NEW.source_response_content_id IS NOT NULL;
    ELSE
        activity_id := NEW.conversation_id;
        participants := NEW.participant_count;
        SELECT is_importing INTO baseline FROM conversation WHERE id = activity_id;
    END IF;
    IF participants < 1 THEN RETURN NEW; END IF;
    SELECT max(value) INTO threshold
    FROM unnest(ARRAY[1,10,25,50,100,250,500,1000,2500,5000,10000,25000,50000,
        100000,250000,500000,1000000,2500000,5000000,10000000,25000000,50000000,
        100000000,250000000,500000000,1000000000]) AS value
    WHERE value <= participants;
    INSERT INTO conversation_inbox (conversation_id, participant_peak, milestone, milestone_at)
    VALUES (activity_id, threshold, CASE WHEN baseline THEN 0 ELSE threshold END,
        CASE WHEN NOT baseline THEN clock_timestamp() END)
    ON CONFLICT (conversation_id) DO UPDATE
    SET participant_peak = excluded.participant_peak,
        milestone = CASE WHEN baseline THEN conversation_inbox.milestone ELSE excluded.milestone END,
        milestone_at = coalesce(excluded.milestone_at, conversation_inbox.milestone_at)
    WHERE conversation_inbox.participant_peak < excluded.participant_peak;
    RETURN NEW;
END;
$$;

CREATE TRIGGER inbox_mapping_milestone AFTER INSERT OR UPDATE OF activated_at
ON conversation_view_snapshot FOR EACH ROW WHEN (NEW.activated_at IS NOT NULL)
EXECUTE FUNCTION record_participation_milestone();

CREATE TRIGGER inbox_comparison_milestone AFTER INSERT ON ranking_conversation_stats_snapshot
FOR EACH ROW EXECUTE FUNCTION record_participation_milestone();

CREATE TRIGGER inbox_qv_milestone AFTER INSERT OR UPDATE OF participant_count ON qv_live_stats
FOR EACH ROW EXECUTE FUNCTION record_participation_milestone();

CREATE TRIGGER inbox_gathering_milestone AFTER INSERT OR UPDATE OF author_id, current_content_id,
deleted_at, account_hidden_at, moderation ON gathering_response
FOR EACH ROW EXECUTE FUNCTION record_participation_milestone();
