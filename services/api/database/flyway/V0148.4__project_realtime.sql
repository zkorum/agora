SET LOCAL lock_timeout = '5s';

CREATE FUNCTION enqueue_project_refresh() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    project_ids integer[];
BEGIN
    IF TG_TABLE_NAME = 'project' THEN
        IF OLD.directory_visibility = 'listed' AND OLD.deleted_at IS NULL THEN
            INSERT INTO realtime_event_outbox (event_type, payload)
            SELECT 'project_changed', jsonb_build_object('sourceVersion', public_id)
            FROM project_content WHERE id = OLD.current_content_id;
        END IF;
        RETURN NULL;
    END IF;
    IF TG_TABLE_NAME = 'project_content' THEN
        INSERT INTO realtime_event_outbox (event_type, payload)
        SELECT 'project_changed', jsonb_build_object('sourceVersion', OLD.public_id)
        FROM project
        WHERE id = OLD.project_id AND current_content_id = OLD.id
          AND directory_visibility = 'listed' AND deleted_at IS NULL;
        RETURN NULL;
    END IF;
    IF TG_TABLE_NAME = 'conversation' THEN
        IF OLD.current_content_id IS NOT NULL AND NOT OLD.is_importing AND OLD.deleted_at IS NULL THEN
            project_ids := array_append(project_ids, OLD.project_id);
        END IF;
        IF NEW.current_content_id IS NOT NULL AND NOT NEW.is_importing AND NEW.deleted_at IS NULL THEN
            project_ids := array_append(project_ids, NEW.project_id);
        END IF;
    ELSE
        project_ids := ARRAY[NEW.project_id, OLD.project_id];
    END IF;
    INSERT INTO realtime_event_outbox (event_type, payload)
    SELECT 'project_changed', jsonb_build_object('sourceVersion', v.public_id)
    FROM project p JOIN project_content v ON v.id = p.current_content_id
    WHERE p.id = ANY(project_ids) AND p.directory_visibility = 'listed' AND p.deleted_at IS NULL
      AND v.deleted_at IS NULL;
    RETURN NULL;
END;
$$;

CREATE TRIGGER project_overview_refresh AFTER UPDATE OF current_content_id, directory_visibility, deleted_at ON project
FOR EACH ROW WHEN ((OLD.current_content_id, OLD.directory_visibility, OLD.deleted_at)
    IS DISTINCT FROM (NEW.current_content_id, NEW.directory_visibility, NEW.deleted_at))
EXECUTE FUNCTION enqueue_project_refresh();

CREATE TRIGGER project_activity_refresh AFTER UPDATE OF current_content_id, project_id, is_indexed, is_importing,
    is_closed, share_when_closed, deleted_at ON conversation
FOR EACH ROW WHEN ((OLD.current_content_id, OLD.project_id, OLD.is_indexed, OLD.is_importing, OLD.is_closed,
                    OLD.share_when_closed, OLD.deleted_at)
    IS DISTINCT FROM (NEW.current_content_id, NEW.project_id, NEW.is_indexed, NEW.is_importing, NEW.is_closed,
                      NEW.share_when_closed, NEW.deleted_at))
EXECUTE FUNCTION enqueue_project_refresh();

CREATE TRIGGER project_order_refresh AFTER UPDATE OF revision ON project_conversation_order
FOR EACH ROW WHEN (OLD.revision IS DISTINCT FROM NEW.revision)
EXECUTE FUNCTION enqueue_project_refresh();

CREATE TRIGGER project_address_refresh AFTER INSERT OR UPDATE OR DELETE ON project_public_slug
FOR EACH ROW EXECUTE FUNCTION enqueue_project_refresh();

CREATE TRIGGER project_content_refresh AFTER UPDATE ON project_content
FOR EACH ROW WHEN ((OLD.title, OLD.subtitle, OLD.body, OLD.body_plain_text, OLD.banner_path,
                    OLD.banner_gradient, OLD.banner_is_full_path, OLD.banner_media_asset_id, OLD.deleted_at)
    IS DISTINCT FROM (NEW.title, NEW.subtitle, NEW.body, NEW.body_plain_text, NEW.banner_path,
                      NEW.banner_gradient, NEW.banner_is_full_path, NEW.banner_media_asset_id, NEW.deleted_at))
EXECUTE FUNCTION enqueue_project_refresh();

CREATE TRIGGER project_document_refresh AFTER UPDATE OF published_at, deleted_at ON project_document
FOR EACH ROW WHEN ((OLD.published_at IS NOT NULL AND OLD.deleted_at IS NULL)
    IS DISTINCT FROM (NEW.published_at IS NOT NULL AND NEW.deleted_at IS NULL))
EXECUTE FUNCTION enqueue_project_refresh();

CREATE TRIGGER project_contact_refresh AFTER INSERT OR UPDATE ON project_contact
FOR EACH ROW EXECUTE FUNCTION enqueue_project_refresh();

CREATE TRIGGER project_attribution_refresh AFTER INSERT OR UPDATE ON project_organization_attribution
FOR EACH ROW EXECUTE FUNCTION enqueue_project_refresh();
