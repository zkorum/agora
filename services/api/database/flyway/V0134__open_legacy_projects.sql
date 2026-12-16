-- List all active Vue "No project" collections, superseding V0120.3's
-- activity-based backfill. Keep each activity's indexing preference.
SET LOCAL lock_timeout = '5s';
LOCK TABLE organization, organization_localization, project, project_content,
    project_public_slug, project_organization_ownership IN SHARE ROW EXCLUSIVE MODE;

-- Give untouched generated titles a new content version. Do not rewrite
-- historical revisions, translations, or facilitator-authored project content.
WITH initial_content AS (
    INSERT INTO project_content (project_id, title, body_plain_text, source_language_code)
    SELECT p.id, 'Untitled project', '', 'en'
    FROM project p
    JOIN organization o ON o.id = p.auto_provisioned_for_organization_id
    LEFT JOIN project_content c ON c.id = p.current_content_id
    WHERE p.deleted_at IS NULL AND p.title = o.display_name
      AND (p.current_content_id IS NULL OR (
          c.project_id = p.id AND c.deleted_at IS NULL AND c.title = p.title
          AND c.subtitle IS NULL AND c.body IS NULL AND coalesce(c.body_plain_text, '') = ''
          AND c.banner_path IS NULL AND c.banner_media_asset_id IS NULL
      ))
    RETURNING project_id, id, title
)
UPDATE project p SET current_content_id = c.id, title = c.title, updated_at = now()
FROM initial_content c WHERE p.id = c.project_id;

-- V0126 allocated handles separately. Leave customized names and other
-- languages alone, including a manually edited default localization.
WITH renamed AS (
    UPDATE organization o
    SET display_name = u.username || '''s organization', updated_at = now()
    FROM "user" u
    WHERE o.auto_provisioned_for_user_id = u.id AND o.deleted_at IS NULL
      AND NOT u.is_deleted AND o.display_name = u.username
      AND o.slug = 'user-' || replace(u.id::text, '-', '')
    RETURNING o.id, o.default_language_code, o.display_name, u.username
)
UPDATE organization_localization l SET display_name = r.display_name, updated_at = now()
FROM renamed r
WHERE l.organization_id = r.id AND l.language_code = r.default_language_code
  AND l.display_name = r.username;

-- V0127 reserved chosen addresses. Give every former collection a new
-- public address instead of exposing its predictable org-<id>-default key.
WITH opened AS (
    UPDATE project
    SET slug = 'project-' || gen_random_uuid()::text,
        directory_visibility = 'listed', updated_at = now()
    WHERE deleted_at IS NULL AND auto_provisioned_for_organization_id IS NOT NULL
    RETURNING id, slug
)
INSERT INTO project_public_slug (slug, project_id, is_current)
SELECT slug, id, true FROM opened;

-- A Vue shortcut is not an ownership grant. Release stale shortcuts on
-- transferred projects without restoring the old owner or deleting content.
UPDATE project p SET auto_provisioned_for_organization_id = NULL
WHERE p.deleted_at IS NULL AND p.auto_provisioned_for_organization_id IS NOT NULL
  AND NOT EXISTS (
      SELECT FROM project_organization_ownership po
      JOIN organization o ON o.id = po.organization_id AND o.deleted_at IS NULL
      WHERE po.project_id = p.id AND po.organization_id = p.auto_provisioned_for_organization_id
        AND po.deleted_at IS NULL
  );

-- Temporary Vue compatibility. Both clients can change ownership. Check the
-- final state so replacing a grant in the same transaction keeps its shortcut.
CREATE FUNCTION release_vue_project_shortcut() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE project p SET auto_provisioned_for_organization_id = NULL
    WHERE p.id = OLD.project_id AND p.deleted_at IS NULL
      AND p.auto_provisioned_for_organization_id = OLD.organization_id
      AND NOT EXISTS (
          SELECT FROM project_organization_ownership po
          WHERE po.project_id = OLD.project_id AND po.organization_id = OLD.organization_id
            AND po.deleted_at IS NULL
      );
    RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER release_vue_project_shortcut
AFTER DELETE OR UPDATE OF project_id, organization_id, deleted_at ON project_organization_ownership
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (OLD.deleted_at IS NULL)
EXECUTE FUNCTION release_vue_project_shortcut();
