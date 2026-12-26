CREATE OR REPLACE FUNCTION pin_waiting_closing_exports() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE conversation_export_generation SET view_snapshot_id = (
        SELECT v.id FROM conversation_view_snapshot v
        JOIN conversation_view_snapshot_checkpoint_reason r ON r.conversation_view_snapshot_id = v.id
        JOIN analysis_snapshot a ON a.id = v.analysis_snapshot_id
        WHERE v.conversation_id = NEW.id AND v.activated_at IS NOT NULL
          AND a.data_generation = NEW.closing_target_revision AND r.reason = 'conversation_closed'
        ORDER BY v.created_at DESC, v.id DESC LIMIT 1
    ), snapshot_pinned = true, pinned_closing = true,
        waiting_closing_epoch = NULL, next_attempt_at = now()
    WHERE conversation_id = NEW.id AND waiting_closing_epoch = NEW.vote_buffer_epoch AND status = 'queued';
    RETURN NULL;
END;
$$;
