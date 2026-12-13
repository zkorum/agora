SET LOCAL lock_timeout = '5s';

-- Keep the existing deferred parent checks, including the read-state fast path.
-- The new variant must have exactly one decision and no legacy details.
CREATE OR REPLACE FUNCTION check_notification_detail_integrity(notification_id_to_check integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    kind notification_type_enum;
    vote_count integer;
    opinion_count integer;
    export_count integer;
    import_count integer;
    decision_count integer;
    detail_count integer;
BEGIN
    SELECT notification_type INTO kind FROM notification
    WHERE id = notification_id_to_check FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;

    SELECT count(*) INTO vote_count FROM notification_opinion_vote WHERE notification_id = notification_id_to_check;
    SELECT count(*) INTO opinion_count FROM notification_new_opinion WHERE notification_id = notification_id_to_check;
    SELECT count(*) INTO export_count FROM notification_export WHERE notification_id = notification_id_to_check;
    SELECT count(*) INTO import_count FROM notification_import WHERE notification_id = notification_id_to_check;
    SELECT count(*) INTO decision_count FROM notification_contribution_decision WHERE notification_id = notification_id_to_check;
    detail_count := vote_count + opinion_count + export_count + import_count + decision_count;

    IF (kind = 'security_add_email' AND detail_count <> 0)
       OR (kind <> 'security_add_email' AND detail_count <> 1)
       OR (kind = 'contribution_decision' AND decision_count <> 1)
       OR (kind = 'opinion_vote' AND vote_count <> 1)
       OR (kind = 'new_opinion' AND opinion_count <> 1)
       OR (kind IN ('export_started', 'export_completed', 'export_failed', 'export_cancelled') AND export_count <> 1)
       OR (kind IN ('import_started', 'import_completed', 'import_failed') AND import_count <> 1)
       OR (kind = 'export_cancelled' AND EXISTS (
           SELECT 1 FROM notification_export WHERE notification_id = notification_id_to_check AND cancellation_reason IS NULL
       ))
       OR (kind <> 'export_cancelled' AND EXISTS (
           SELECT 1 FROM notification_export WHERE notification_id = notification_id_to_check AND cancellation_reason IS NOT NULL
       ))
       OR (kind <> 'export_failed' AND EXISTS (
           SELECT 1 FROM notification_export WHERE notification_id = notification_id_to_check AND failure_reason IS NOT NULL
       )) THEN
        RAISE EXCEPTION 'Notification % has inconsistent % details', notification_id_to_check, kind
            USING ERRCODE = '23514', CONSTRAINT = 'notification_detail_integrity';
    END IF;
END;
$$;

CREATE TRIGGER notification_decision_parent_lock BEFORE INSERT OR UPDATE OR DELETE ON notification_contribution_decision
FOR EACH ROW EXECUTE FUNCTION lock_notification_detail_parent();
CREATE CONSTRAINT TRIGGER notification_decision_integrity AFTER INSERT OR UPDATE OR DELETE ON notification_contribution_decision
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_notification_detail_integrity();
