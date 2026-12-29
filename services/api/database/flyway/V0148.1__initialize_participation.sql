CREATE FUNCTION participation_milestone(participants integer) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT max(value) FROM unnest(ARRAY[0,1,10,25,50,100,250,500,1000,2500,5000,
        10000,25000,50000,100000,250000,500000,1000000,2500000,5000000,
        10000000,25000000,50000000,100000000,250000000,500000000,1000000000]) AS value
    WHERE value <= participants
$$;

CREATE FUNCTION gathering_response_active(r gathering_response) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT r.author_id IS NOT NULL AND r.current_content_id IS NOT NULL
       AND r.deleted_at IS NULL AND r.account_hidden_at IS NULL AND r.moderation IS NULL
$$;

INSERT INTO gathering_stats (conversation_id, participant_count)
SELECT r.conversation_id, count(*)::integer
FROM gathering_response r JOIN "user" u ON u.id = r.author_id
WHERE gathering_response_active(r) AND NOT u.is_deleted AND u.auth_restricted_at IS NULL
GROUP BY r.conversation_id;

INSERT INTO conversation_inbox (conversation_id, reached_milestone)
SELECT id, participation_milestone(participants)
FROM (
    SELECT c.id, CASE
        WHEN c.conversation_type = 'gathering' THEN g.participant_count
        WHEN c.prioritization_type = 'qv' THEN q.participant_count
        WHEN c.prioritization_type = 'comparisons' THEN coalesce((
            SELECT s.participant_count FROM ranking_conversation_stats_snapshot s
            WHERE s.conversation_id = c.id AND s.deleted_at IS NULL AND s.derived_from_close_id IS NULL
            ORDER BY s.created_at DESC, s.id DESC LIMIT 1
        ), r.participant_count)
        ELSE (
            SELECT v.participant_count FROM conversation_view_snapshot v
            WHERE v.conversation_id = c.id AND v.activated_at IS NOT NULL
              AND v.close_replacement_generation IS NULL
            ORDER BY v.created_at DESC, v.id DESC LIMIT 1
        )
    END AS participants
    FROM conversation c
    LEFT JOIN gathering_stats g ON g.conversation_id = c.id
    LEFT JOIN qv_live_stats q ON q.conversation_id = c.id
    LEFT JOIN ranking_conversation_config r ON r.id = c.ranking_config_id
    WHERE c.deleted_at IS NULL
    OFFSET 0
) current_counts
WHERE participants > 0;
