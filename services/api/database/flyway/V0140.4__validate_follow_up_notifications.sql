SET LOCAL lock_timeout = '5s';

ALTER FUNCTION check_notification_detail_integrity(integer)
    RENAME TO check_legacy_notification_detail_integrity;

CREATE FUNCTION check_notification_detail_integrity(notification_id_to_check integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    kind notification_type_enum;
BEGIN
    SELECT notification_type INTO kind FROM notification
    WHERE id = notification_id_to_check FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;

    IF kind NOT IN ('follow_up_published', 'participant_moderation') THEN
        PERFORM check_legacy_notification_detail_integrity(notification_id_to_check);
    ELSIF EXISTS (SELECT FROM notification_opinion_vote WHERE notification_id = notification_id_to_check)
       OR EXISTS (SELECT FROM notification_new_opinion WHERE notification_id = notification_id_to_check)
       OR EXISTS (SELECT FROM notification_export WHERE notification_id = notification_id_to_check)
       OR EXISTS (SELECT FROM notification_import WHERE notification_id = notification_id_to_check)
       OR EXISTS (SELECT FROM notification_contribution_decision WHERE notification_id = notification_id_to_check)
    THEN
        RAISE EXCEPTION 'Notification % has inconsistent % details', notification_id_to_check, kind
            USING ERRCODE = '23514', CONSTRAINT = 'notification_detail_integrity';
    END IF;
END;
$$;
