SET LOCAL lock_timeout = '5s';

CREATE FUNCTION enqueue_inbox_refresh() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    reference jsonb;
BEGIN
    CASE TG_TABLE_NAME
        WHEN 'inbox_event' THEN
            reference := jsonb_build_object('eventIds', jsonb_build_array(NEW.id));
        WHEN 'organization_invitation' THEN
            SELECT jsonb_build_object('emailId', id) INTO reference
            FROM email
            WHERE email = COALESCE(NEW.recipient_email, OLD.recipient_email) AND NOT is_deleted;
            IF reference IS NULL THEN RETURN NULL; END IF;
        WHEN 'email' THEN
            IF NOT EXISTS (
                SELECT FROM organization_invitation
                WHERE recipient_email = NEW.email AND status = 'pending' AND expires_at > clock_timestamp()
            ) AND NOT EXISTS (
                SELECT FROM notification
                WHERE user_id = NEW.user_id AND security_key = 'add_email'
            ) THEN RETURN NULL; END IF;
            reference := jsonb_build_object('emailId', NEW.id);
        WHEN 'project_ownership_invitation' THEN
            reference := jsonb_build_object('targetOrganizationId', NEW.target_organization_id);
        ELSE
            reference := jsonb_build_object('conversationId', NEW.conversation_id);
    END CASE;
    INSERT INTO realtime_event_outbox (event_type, payload)
    VALUES ('inbox_changed', reference);
    RETURN NULL;
END;
$$;

CREATE TRIGGER inbox_event_revision_refresh AFTER UPDATE OF id ON inbox_event
FOR EACH ROW EXECUTE FUNCTION enqueue_inbox_refresh();

CREATE FUNCTION enqueue_inbox_inserts() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME = 'notification' THEN
        INSERT INTO realtime_event_outbox (event_type, payload)
        SELECT 'inbox_changed', jsonb_build_object('notificationIds', jsonb_agg(id))
        FROM (
            SELECT id, (row_number() OVER () - 1) / 32 AS batch
            FROM inserted
            WHERE notification_type IN
                ('participant_moderation', 'contribution_decision', 'follow_up_published', 'security_add_email',
                 'opinion_vote', 'import_started', 'import_completed', 'import_failed')
        ) notices GROUP BY batch;
    ELSE
        INSERT INTO realtime_event_outbox (event_type, payload)
        SELECT 'inbox_changed', jsonb_build_object('eventIds', jsonb_agg(id))
        FROM (
            SELECT id, (row_number() OVER () - 1) / 32 AS batch FROM inserted
        ) events GROUP BY batch;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER inbox_event_refresh AFTER INSERT ON inbox_event
REFERENCING NEW TABLE AS inserted
FOR EACH STATEMENT EXECUTE FUNCTION enqueue_inbox_inserts();

CREATE TRIGGER notification_inbox_refresh AFTER INSERT ON notification
REFERENCING NEW TABLE AS inserted
FOR EACH STATEMENT EXECUTE FUNCTION enqueue_inbox_inserts();

CREATE TRIGGER organization_invitation_refresh AFTER INSERT OR UPDATE OF status, expires_at ON organization_invitation
FOR EACH ROW EXECUTE FUNCTION enqueue_inbox_refresh();

CREATE TRIGGER inbox_email_refresh AFTER INSERT ON email
FOR EACH ROW WHEN (NOT NEW.is_deleted) EXECUTE FUNCTION enqueue_inbox_refresh();

CREATE TRIGGER ownership_invitation_refresh AFTER INSERT OR UPDATE OF status, expires_at ON project_ownership_invitation
FOR EACH ROW EXECUTE FUNCTION enqueue_inbox_refresh();

CREATE TRIGGER conversation_inbox_created AFTER INSERT ON conversation_inbox
FOR EACH ROW WHEN (NEW.revision > 0 OR NEW.milestone > 0)
EXECUTE FUNCTION enqueue_inbox_refresh();

CREATE TRIGGER conversation_inbox_changed AFTER UPDATE ON conversation_inbox
FOR EACH ROW WHEN (NEW.revision <> OLD.revision OR NEW.milestone <> OLD.milestone)
EXECUTE FUNCTION enqueue_inbox_refresh();

CREATE FUNCTION enqueue_review_refresh() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO realtime_event_outbox (event_type, payload)
        SELECT 'inbox_changed', jsonb_build_object('conversationId', conversation_id)
        FROM changed GROUP BY conversation_id;
    ELSE
        INSERT INTO realtime_event_outbox (event_type, payload)
        SELECT 'inbox_changed', jsonb_build_object('conversationId', changed.conversation_id)
        FROM changed JOIN previous USING (id)
        WHERE changed.status IS DISTINCT FROM previous.status
        GROUP BY changed.conversation_id;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER opinion_review_insert AFTER INSERT ON opinion_submission
REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION enqueue_review_refresh();
CREATE TRIGGER opinion_review_update AFTER UPDATE ON opinion_submission
REFERENCING OLD TABLE AS previous NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION enqueue_review_refresh();
CREATE TRIGGER prioritization_review_insert AFTER INSERT ON prioritization_item_submission
REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION enqueue_review_refresh();
CREATE TRIGGER prioritization_review_update AFTER UPDATE ON prioritization_item_submission
REFERENCING OLD TABLE AS previous NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION enqueue_review_refresh();
CREATE TRIGGER gathering_review_insert AFTER INSERT ON gathering_response_submission
REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION enqueue_review_refresh();
CREATE TRIGGER gathering_review_update AFTER UPDATE ON gathering_response_submission
REFERENCING OLD TABLE AS previous NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION enqueue_review_refresh();

CREATE FUNCTION enqueue_inbox_read_refresh() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME = 'inbox_receipt' THEN
        INSERT INTO realtime_event_outbox (event_type, payload)
        SELECT DISTINCT 'inbox_changed', jsonb_build_object('userId', user_id) FROM changed;
    ELSE
        INSERT INTO realtime_event_outbox (event_type, payload)
        SELECT DISTINCT 'inbox_changed', jsonb_build_object('userId', changed.user_id)
        FROM changed JOIN previous USING (id)
        WHERE changed.is_read <> previous.is_read;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER notification_read_refresh AFTER UPDATE ON notification
REFERENCING OLD TABLE AS previous NEW TABLE AS changed
FOR EACH STATEMENT EXECUTE FUNCTION enqueue_inbox_read_refresh();

CREATE TRIGGER inbox_event_read_refresh AFTER UPDATE ON inbox_event
REFERENCING OLD TABLE AS previous NEW TABLE AS changed
FOR EACH STATEMENT EXECUTE FUNCTION enqueue_inbox_read_refresh();

CREATE TRIGGER inbox_receipt_insert_refresh AFTER INSERT ON inbox_receipt
REFERENCING NEW TABLE AS changed
FOR EACH STATEMENT EXECUTE FUNCTION enqueue_inbox_read_refresh();

CREATE TRIGGER inbox_receipt_update_refresh AFTER UPDATE ON inbox_receipt
REFERENCING NEW TABLE AS changed
FOR EACH STATEMENT EXECUTE FUNCTION enqueue_inbox_read_refresh();
