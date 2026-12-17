-- Direct V0118.2 upgrade. Set final visibility before V0128 orders activities.
SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';
LOCK TABLE user_display_language, organization, organization_localization, project, project_content,
    project_content_translation, project_content_banner_localization,
    project_public_slug, project_organization_ownership, conversation,
    project_translation_target_language, project_contact, project_organization_attribution,
    project_external_organization, project_external_organization_localization,
    conversation_email_update_scope_safety_block IN SHARE ROW EXCLUSIVE MODE;

-- V0125 just created this registry. Never reassign an existing reservation.
DO $$
BEGIN
    IF EXISTS (SELECT FROM project_public_slug) THEN
        RAISE EXCEPTION 'Unexpected project addresses: reconcile the inventory in COORDINATED_UPGRADE.md before continuing';
    END IF;
END $$;

-- Vue's Private flag is the inverse of is_indexed. Use the saved choice, not
-- effective discovery: both kinds originally lived in an unlisted collection.
-- Only split a still-owned personal shortcut. Keep the original project for
-- the listed side, or reuse it unlisted for a private-only collection.
CREATE TEMP TABLE personal_collections ON COMMIT DROP AS
WITH collections AS (
    SELECT p.id AS project_id, bool_or(c.is_indexed) AS has_public,
           bool_or(NOT c.is_indexed) AS has_private,
           coalesce(d.language_code, o.default_language_code)::text AS language_code
    FROM project p
    JOIN organization o ON o.id = p.auto_provisioned_for_organization_id
    JOIN "user" u ON u.id = o.auto_provisioned_for_user_id
    LEFT JOIN user_display_language d ON d.user_id = u.id
    JOIN project_organization_ownership po ON po.project_id = p.id AND po.organization_id = o.id
    LEFT JOIN conversation c ON c.project_id = p.id
        AND c.deleted_at IS NULL AND c.current_content_id IS NOT NULL AND NOT c.is_importing
    WHERE p.deleted_at IS NULL AND o.deleted_at IS NULL AND po.deleted_at IS NULL AND NOT u.is_deleted
    GROUP BY p.id, d.language_code, o.default_language_code
), titles(language_code, listed, unlisted, untitled) AS (
    -- These are initial authored titles, not live UI labels. Keep their source
    -- language in sync with the actual text, including the English fallback.
    VALUES
        ('ar', 'الأنشطة المُدرجة', 'الأنشطة غير المُدرجة', 'مشروع بلا عنوان'),
        ('de', 'Gelistete Aktivitäten', 'Nicht gelistete Aktivitäten', 'Unbenanntes Projekt'),
        ('es', 'Actividades listadas', 'Actividades no listadas', 'Proyecto sin título'),
        ('fa', 'فعالیت‌های فهرست‌شده', 'فعالیت‌های فهرست‌نشده', 'پروژه بدون عنوان'),
        ('fr', 'Activités référencées', 'Activités non référencées', 'Projet sans titre'),
        ('he', 'פעילויות שמופיעות ברשימה', 'פעילויות שלא מופיעות ברשימה', 'פרויקט ללא כותרת'),
        ('hi', 'सूचीबद्ध गतिविधियाँ', 'गैर-सूचीबद्ध गतिविधियाँ', 'बिना नाम की परियोजना'),
        ('ja', '一覧に掲載されたアクティビティ', '一覧に掲載されていないアクティビティ', '無題のプロジェクト'),
        ('ky', 'Тизмеге киргизилген иш-чаралар', 'Тизмеге киргизилбеген иш-чаралар', 'Аталышы жок долбоор'),
        ('ru', 'Активности в каталоге', 'Активности вне каталога', 'Проект без названия'),
        ('zh-Hans', '已列出的活动', '未列出的活动', '未命名项目'),
        ('zh-Hant', '已列出的活動', '未列出的活動', '未命名專案')
)
SELECT c.project_id, c.has_private AND NOT c.has_public AS private_only,
       CASE WHEN c.has_public AND c.has_private
            THEN nextval(pg_get_serial_sequence('project', 'id'))::integer END AS unlisted_id,
       CASE WHEN c.has_public THEN coalesce(t.listed, 'Listed activities')
            WHEN c.has_private THEN coalesce(t.unlisted, 'Unlisted activities')
            ELSE coalesce(t.untitled, 'Untitled project') END AS original_title,
       coalesce(t.unlisted, 'Unlisted activities') AS unlisted_title,
       coalesce(t.language_code, 'en')::spoken_language_code AS source_language_code
FROM collections c LEFT JOIN titles t USING (language_code);

-- Only the original keeps the unique Vue shortcut. Preserve inherited settings
-- and all active owners, including co-owners, without granting new access.
INSERT INTO project (
    id, slug, title, directory_visibility, dynamic_translation_enabled, pre_moderation_enabled,
    participation_mode, conversation_email_update_default_enabled,
    conversation_email_update_default_updated_at, conversation_email_update_default_updated_by_user_id
) OVERRIDING SYSTEM VALUE
SELECT s.unlisted_id, 'project-' || gen_random_uuid()::text, s.unlisted_title, 'unlisted',
       p.dynamic_translation_enabled, p.pre_moderation_enabled, p.participation_mode,
       p.conversation_email_update_default_enabled, p.conversation_email_update_default_updated_at,
       p.conversation_email_update_default_updated_by_user_id
FROM personal_collections s JOIN project p ON p.id = s.project_id
WHERE s.unlisted_id IS NOT NULL;

WITH content AS (
    INSERT INTO project_content (project_id, title, body_plain_text, source_language_code)
    SELECT unlisted_id, unlisted_title, '', source_language_code
    FROM personal_collections WHERE unlisted_id IS NOT NULL
    RETURNING project_id, id
)
UPDATE project p SET current_content_id = c.id FROM content c WHERE p.id = c.project_id;

INSERT INTO project_organization_ownership (project_id, organization_id)
SELECT s.unlisted_id, po.organization_id
FROM personal_collections s JOIN project_organization_ownership po USING (project_id)
JOIN organization o ON o.id = po.organization_id
WHERE s.unlisted_id IS NOT NULL AND po.deleted_at IS NULL AND o.deleted_at IS NULL;

INSERT INTO project_translation_target_language (project_id, language_code)
SELECT s.unlisted_id, l.language_code
FROM personal_collections s JOIN project_translation_target_language l USING (project_id)
WHERE s.unlisted_id IS NOT NULL AND l.deleted_at IS NULL;

-- External credits and contact affiliations have project-scoped foreign keys.
CREATE TEMP TABLE split_affiliations ON COMMIT DROP AS
SELECT e.id AS original_id, s.unlisted_id,
       nextval(pg_get_serial_sequence('project_external_organization', 'id'))::integer AS new_id
FROM personal_collections s JOIN project_external_organization e USING (project_id)
WHERE s.unlisted_id IS NOT NULL AND e.deleted_at IS NULL;

INSERT INTO project_external_organization (
    id, project_id, display_name, default_language_code, description,
    image_path, is_full_image_path, logo_media_asset_id, website_url
) OVERRIDING SYSTEM VALUE
SELECT a.new_id, a.unlisted_id, e.display_name, e.default_language_code, e.description,
       e.image_path, e.is_full_image_path, e.logo_media_asset_id, e.website_url
FROM split_affiliations a JOIN project_external_organization e ON e.id = a.original_id;

INSERT INTO project_external_organization_localization (
    external_organization_id, language_code, display_name, description, website_url, image_path, is_full_image_path
)
SELECT a.new_id, l.language_code, l.display_name, l.description, l.website_url, l.image_path, l.is_full_image_path
FROM split_affiliations a JOIN project_external_organization_localization l ON l.external_organization_id = a.original_id
WHERE l.deleted_at IS NULL;

INSERT INTO project_organization_attribution (project_id, role, sort_order, organization_id, external_organization_id)
SELECT s.unlisted_id, t.role, t.sort_order, t.organization_id, a.new_id
FROM personal_collections s JOIN project_organization_attribution t USING (project_id)
LEFT JOIN split_affiliations a ON a.original_id = t.external_organization_id
WHERE s.unlisted_id IS NOT NULL AND t.deleted_at IS NULL
  AND (t.organization_id IS NOT NULL OR a.new_id IS NOT NULL);

INSERT INTO project_contact (
    project_id, first_name, last_name, role_label, email, website_url,
    image_path, is_full_image_path, organization_id, external_organization_id
)
SELECT s.unlisted_id, c.first_name, c.last_name, c.role_label, c.email, c.website_url,
       c.image_path, c.is_full_image_path, c.organization_id, a.new_id
FROM personal_collections s JOIN project_contact c USING (project_id)
LEFT JOIN split_affiliations a ON a.original_id = c.external_organization_id
WHERE s.unlisted_id IS NOT NULL AND c.deleted_at IS NULL;

-- Carry forward active sending blocks, not subscriptions to a different project.
INSERT INTO conversation_email_update_scope_safety_block (target_kind, project_id, reason, created_by_user_id)
SELECT 'project', s.unlisted_id, b.reason, b.created_by_user_id
FROM personal_collections s JOIN conversation_email_update_scope_safety_block b USING (project_id)
WHERE s.unlisted_id IS NOT NULL AND b.target_kind = 'project' AND b.lifted_at IS NULL;

-- V0100.1 records the new assignment without rewriting historical deliveries.
UPDATE conversation c SET project_id = s.unlisted_id
FROM personal_collections s
WHERE c.project_id = s.project_id AND s.unlisted_id IS NOT NULL AND NOT c.is_indexed
  AND c.deleted_at IS NULL AND c.current_content_id IS NOT NULL AND NOT c.is_importing;

-- Give untouched generated titles a new content version. Do not rewrite
-- historical revisions, translations, or facilitator-authored project content.
WITH initial_content AS (
    INSERT INTO project_content (project_id, title, body_plain_text, source_language_code)
    SELECT p.id, coalesce(s.original_title, 'Untitled project'), '', coalesce(s.source_language_code, 'en')
    FROM project p
    JOIN organization o ON o.id = p.auto_provisioned_for_organization_id
    LEFT JOIN personal_collections s ON s.project_id = p.id
    LEFT JOIN project_content c ON c.id = p.current_content_id
    WHERE p.deleted_at IS NULL AND p.title = o.display_name
      AND (p.current_content_id IS NULL OR (
          c.project_id = p.id AND c.deleted_at IS NULL AND c.title = p.title
          AND c.subtitle IS NULL AND c.body IS NULL AND coalesce(c.body_plain_text, '') = ''
          AND c.banner_path IS NULL AND c.banner_media_asset_id IS NULL
          -- A new current_content_id would detach these facilitator edits.
          AND NOT EXISTS (
              SELECT FROM project_content_translation t
              WHERE t.project_content_id = c.id AND t.deleted_at IS NULL AND t.source_kind = 'manual'
          )
          AND NOT EXISTS (
              SELECT FROM project_content_banner_localization b
              WHERE b.project_content_id = c.id AND b.deleted_at IS NULL
          )
      ))
    RETURNING project_id, id, title
)
-- The Vue administrator could rename a default project without clearing
-- its shortcut. Replace only the exact key generated for its original owner.
UPDATE project p
SET current_content_id = coalesce(c.id, p.current_content_id),
    title = coalesce(c.title, p.title),
    slug = CASE WHEN p.slug = 'org-' || p.auto_provisioned_for_organization_id || '-default'
                THEN 'project-' || gen_random_uuid()::text ELSE p.slug END,
    directory_visibility = CASE WHEN s.private_only
                                THEN 'unlisted'::directory_visibility ELSE 'listed'::directory_visibility END,
    updated_at = now()
FROM project original LEFT JOIN initial_content c ON c.project_id = original.id
LEFT JOIN personal_collections s ON s.project_id = original.id
WHERE p.id = original.id AND p.deleted_at IS NULL
  AND p.auto_provisioned_for_organization_id IS NOT NULL;

-- Reserve all active addresses, even unlisted or explicitly chosen project-<uuid>
-- addresses. Never change the visibility of a regular Vue project.
INSERT INTO project_public_slug (slug, project_id, is_current)
SELECT slug, id, true FROM project WHERE deleted_at IS NULL;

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
