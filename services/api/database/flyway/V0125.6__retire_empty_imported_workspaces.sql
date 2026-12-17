-- V0071.1 provisioned personal workspaces even for imported participants.
-- Retire only untouched pairs before V0126/V0127 publish profile and project
-- addresses. Keep the participant identities and all participation history.
SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';
LOCK TABLE "user", organization, organization_membership, project,
    project_organization_ownership, project_content, conversation, conversation_draft,
    project_document IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE imported_workspaces ON COMMIT DROP AS
SELECT o.id AS organization_id, o.auto_provisioned_for_user_id AS user_id,
       p.id AS project_id
FROM organization o
JOIN "user" u ON u.id = o.auto_provisioned_for_user_id AND u.is_imported
LEFT JOIN project p ON p.auto_provisioned_for_organization_id = o.id AND p.deleted_at IS NULL
WHERE o.deleted_at IS NULL AND o.slug = 'user-' || replace(u.id::text, '-', '');

-- Never infer ownership from a shortcut, or hide an exception by publishing
-- it as an ordinary project. Resolve unexpected workspaces before retrying.
DO $$
DECLARE
    unexpected bigint;
BEGIN
    SELECT count(DISTINCT w.organization_id) INTO unexpected
    FROM imported_workspaces w
    JOIN organization o ON o.id = w.organization_id
    LEFT JOIN project p ON p.id = w.project_id
    LEFT JOIN project_content c ON c.project_id = p.id
    WHERE p.id IS NULL OR p.slug <> 'org-' || o.id || '-default'
       OR p.title <> o.display_name
       OR o.directory_visibility <> 'unlisted' OR p.directory_visibility <> 'unlisted'
       OR o.image_path IS NOT NULL OR o.website_url IS NOT NULL OR coalesce(o.description, '') <> ''
       OR o.id IN (SELECT organization_id FROM organization_localization l
                   WHERE l.image_path IS NOT NULL OR l.website_url IS NOT NULL OR coalesce(l.description, '') <> '')
       OR NOT EXISTS (SELECT FROM project_organization_ownership po
                      WHERE po.organization_id = o.id AND po.project_id = p.id AND po.deleted_at IS NULL)
       OR EXISTS (SELECT FROM project_organization_ownership po
                  WHERE po.project_id = p.id AND po.organization_id <> o.id AND po.deleted_at IS NULL)
       OR EXISTS (SELECT FROM project_organization_ownership po
                  WHERE po.organization_id = o.id AND po.project_id <> p.id AND po.deleted_at IS NULL)
       OR EXISTS (SELECT FROM organization_membership m
                  WHERE m.organization_id = o.id AND m.user_id <> w.user_id AND m.deleted_at IS NULL)
       OR c.id IS DISTINCT FROM p.current_content_id OR c.title <> p.title
       OR c.subtitle IS NOT NULL OR c.body IS NOT NULL OR coalesce(c.body_plain_text, '') <> ''
       OR c.banner_path IS NOT NULL OR c.banner_media_asset_id IS NOT NULL
       OR c.id IN (SELECT project_content_id FROM project_content_translation)
       OR c.id IN (SELECT project_content_id FROM project_content_banner_localization)
       OR o.id IN (SELECT organization_id FROM organization_handle)
       OR o.id IN (SELECT organization_id FROM project_contact)
       OR o.id IN (SELECT organization_id FROM project_organization_attribution)
       OR p.id IN (SELECT project_id FROM conversation)
       OR p.id IN (SELECT project_id FROM conversation_draft)
       OR p.id IN (SELECT project_id FROM project_document)
       OR p.id IN (SELECT project_id FROM project_contact)
       OR p.id IN (SELECT project_id FROM project_organization_attribution)
       OR p.id IN (SELECT project_id FROM project_external_organization)
       OR p.id IN (SELECT project_id FROM project_survey_revision);
    IF unexpected > 0 THEN
        RAISE EXCEPTION 'Review % unexpected imported workspaces before allocating addresses', unexpected;
    END IF;
END $$;

UPDATE project p SET deleted_at = now(), updated_at = now()
FROM imported_workspaces w WHERE p.id = w.project_id;

UPDATE organization_membership m SET deleted_at = now(), updated_at = now()
FROM imported_workspaces w
WHERE m.organization_id = w.organization_id AND m.user_id = w.user_id AND m.deleted_at IS NULL;

UPDATE organization o SET deleted_at = now(), updated_at = now()
FROM imported_workspaces w WHERE o.id = w.organization_id;
