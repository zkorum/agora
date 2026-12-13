-- Upgrade from V0118.2 with project writers drained. Svelte has not written
-- production data: even a project-<uuid> slug can be a chosen legacy address.
SET LOCAL lock_timeout = '5s';
LOCK TABLE project, project_public_slug IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM project p
        LEFT JOIN project_public_slug current_address
            ON current_address.project_id = p.id AND current_address.is_current
        LEFT JOIN project_public_slug reserved ON reserved.slug = p.slug
        WHERE p.deleted_at IS NULL
          AND (
              reserved.project_id <> p.id
              OR reserved.is_current = false
              OR current_address.slug <> p.slug
              OR (current_address.slug IS NOT NULL
                  AND p.auto_provisioned_for_organization_id IS NOT NULL)
          )
    ) THEN
        RAISE EXCEPTION 'Conflicting project addresses: reconcile the inventory in COORDINATED_UPGRADE.md before continuing';
    END IF;
END $$;

-- Reserving listed and unlisted addresses does not publish a project.
INSERT INTO project_public_slug (slug, project_id, is_current)
SELECT p.slug, p.id, true
FROM project p
WHERE p.deleted_at IS NULL
  AND p.auto_provisioned_for_organization_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM project_public_slug a WHERE a.project_id = p.id AND a.is_current);
