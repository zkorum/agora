-- Capture and publication compare this revision so a lagging replica or an
-- in-flight upload cannot expose descriptions after labeling is disabled.
CREATE FUNCTION update_export_ai_label_visibility() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE conversation_export_disclosure AS d SET revision = d.revision + 1
    FROM conversation AS c
    WHERE c.polis_config_id = NEW.id AND d.conversation_id = c.id;
    RETURN NEW;
END;
$$;

CREATE TRIGGER export_ai_label_visibility AFTER UPDATE OF ai_labeling_enabled ON polis_conversation_config
FOR EACH ROW WHEN (OLD.ai_labeling_enabled IS DISTINCT FROM NEW.ai_labeling_enabled)
EXECUTE FUNCTION update_export_ai_label_visibility();
