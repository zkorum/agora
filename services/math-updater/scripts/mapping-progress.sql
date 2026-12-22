\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SELECT w.opinion_group_spec_id AS spec,
       p.analysis_data_generation AS input_generation,
       p.analysis_invalidation_generation AS last_invalidation,
       w.running_data_generation AS running,
       w.last_completed_data_generation AS completed,
       w.persisted_analysis_snapshot_id IS NOT NULL AS awaiting_completion,
       w.lease_expires_at, w.last_error_code,
       recent.generation AS activated_generation,
       recent.total_vote_count, recent.activated_at, recent.view_id
FROM conversation c
JOIN polis_conversation_config p ON p.id = c.polis_config_id
JOIN analysis_work_state w ON w.conversation_id = c.id AND NOT w.uses_closing_inputs
LEFT JOIN LATERAL (
    SELECT a.data_generation AS generation, v.total_vote_count, v.activated_at, v.id AS view_id
    FROM conversation_view_snapshot v
    JOIN analysis_snapshot a ON a.id = v.analysis_snapshot_id AND a.conversation_id = c.id
    WHERE v.conversation_id = c.id
      AND v.opinion_group_spec_id = w.opinion_group_spec_id
      AND v.activated_at IS NOT NULL
      AND v.view_reason = 'analysis_completed'
      AND v.close_replacement_generation IS NULL
    ORDER BY v.activated_at DESC, v.id DESC
    LIMIT 10
) recent ON true
WHERE c.id = :'conversation_id'::integer AND NOT c.is_closed AND c.deleted_at IS NULL
ORDER BY spec, recent.activated_at DESC, recent.view_id DESC;
COMMIT;
