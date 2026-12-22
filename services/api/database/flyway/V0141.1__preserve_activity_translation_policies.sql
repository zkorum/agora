SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';
LOCK TABLE "user", user_display_language, organization, organization_membership, project, project_content,
    project_translation_target_language, project_public_slug, project_organization_ownership,
    project_contact, project_organization_attribution, project_external_organization,
    project_external_organization_localization, conversation, conversation_content,
    conversation_translation_target_language, conversation_link, conversation_draft,
    project_conversation_order, project_conversation_position, participant_moderation,
    survey_config, prioritization_ranking_source, mapping_generation,
    conversation_email_update, conversation_email_update_delivery,
    conversation_email_update_recipient, conversation_email_update_delivery_attempt,
    conversation_email_update_action_token,
    conversation_email_update_scope_safety_block,
    conversation_email_update_user_project_preference,
    conversation_email_update_user_conversation_preference IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE activity_language_overrides ON COMMIT DROP AS
WITH supported AS (
    SELECT unnest(enum_range(NULL::display_language_code))::text AS code
), settings AS (
    SELECT c.id AS conversation_id, c.project_id, c.slug_id,
           CASE WHEN c.is_indexed THEN p.directory_visibility ELSE 'unlisted' END AS visibility,
           c.dynamic_translation_enabled AS enabled, p.dynamic_translation_enabled AS project_enabled,
           detected.code AS detected, coalesce(base.code, 'en') AS base,
           ARRAY(SELECT t.language_code::text FROM conversation_translation_target_language t
                 WHERE t.conversation_id = c.id AND t.deleted_at IS NULL ORDER BY t.id) AS stored,
           ARRAY(SELECT t.language_code::text FROM project_translation_target_language t
                 WHERE t.project_id = p.id AND t.deleted_at IS NULL ORDER BY t.id) AS extras
    FROM conversation c
    JOIN project p ON p.id = c.project_id AND p.deleted_at IS NULL
    JOIN conversation_content cc ON cc.id = c.current_content_id
    LEFT JOIN project_content pc ON pc.id = p.current_content_id
    LEFT JOIN supported detected ON detected.code = cc.source_language_code::text
    LEFT JOIN supported base ON base.code = pc.source_language_code::text
    WHERE c.deleted_at IS NULL AND NOT c.is_importing AND c.language_settings_source = 'conversation_override'
)
SELECT s.*,
       CASE WHEN enabled THEN ARRAY(
           SELECT DISTINCT code FROM unnest(array_append(stored, detected)) code
           WHERE code IS NOT NULL ORDER BY code
       ) ELSE '{}'::text[] END AS targets,
       CASE WHEN project_enabled THEN ARRAY(
           SELECT DISTINCT code FROM unnest(array_append(extras, base)) code ORDER BY code
       ) ELSE '{}'::text[] END AS project_targets
FROM settings s;

DO $$
DECLARE invalid_activity integer;
BEGIN
    SELECT conversation_id INTO invalid_activity
    FROM activity_language_overrides
    WHERE (enabled AND (cardinality(targets) = 0 OR cardinality(array_remove(stored, detected)) > 2))
       OR (project_enabled AND cardinality(extras) > 2)
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Review language targets for activity % before retiring overrides: enabled projects require a supported base and at most two additional languages', invalid_activity;
    END IF;
END $$;

CREATE TEMP TABLE language_moves ON COMMIT DROP AS
SELECT a.conversation_id, a.project_id, a.slug_id, a.visibility, a.enabled, a.targets,
       dense_rank() OVER (ORDER BY a.project_id, a.visibility, a.enabled, a.targets) AS group_id,
       pos.position
FROM activity_language_overrides a
LEFT JOIN project_conversation_position pos USING (project_id, conversation_id)
WHERE (a.enabled, a.targets) IS DISTINCT FROM (a.project_enabled, a.project_targets);

CREATE TEMP TABLE language_owners ON COMMIT DROP AS
SELECT po.project_id, o.id AS organization_id, o.default_language_code::text AS organization_language,
       d.language_code::text AS personal_language
FROM project_organization_ownership po
JOIN organization o ON o.id = po.organization_id AND o.deleted_at IS NULL
LEFT JOIN "user" u ON u.id = o.auto_provisioned_for_user_id AND NOT u.is_deleted
LEFT JOIN user_display_language d ON d.user_id = u.id
WHERE po.deleted_at IS NULL AND po.project_id IN (SELECT project_id FROM language_moves);

CREATE TEMP TABLE language_inherited_subscriptions ON COMMIT DROP AS
SELECT m.conversation_id, m.group_id, p.user_id,
       CASE
           WHEN encode(sha256(convert_to(src.slug || '/' || m.slug_id, 'UTF8')), 'hex')
                    = '809071ca02942d1becdd12d84d51a4390737fdc60f84030c0268fe19f3f12639'
                AND m.visibility = 'unlisted'
                AND NOT EXISTS (SELECT FROM language_moves other
                                WHERE other.group_id = m.group_id AND other.conversation_id <> m.conversation_id)
               THEN 'copy_to_test_project'
           WHEN src.auto_provisioned_for_organization_id IS NOT NULL
                AND NOT coalesce(c.conversation_email_update_enabled_override, src.conversation_email_update_default_enabled)
                AND EXISTS (
                    SELECT FROM language_owners o
                    JOIN organization_membership b ON b.organization_id = o.organization_id
                    WHERE o.project_id = m.project_id AND b.user_id = p.user_id
                      AND b.deleted_at IS NULL AND b.role IN ('admin', 'manager')
                ) THEN 'keep_original_only'
           ELSE 'review'
       END AS decision
FROM language_moves m
JOIN project src ON src.id = m.project_id
JOIN conversation c ON c.id = m.conversation_id
JOIN conversation_email_update_user_project_preference p ON p.project_id = m.project_id AND p.enabled
JOIN "user" u ON u.id = p.user_id AND NOT u.is_deleted
LEFT JOIN conversation_email_update_user_conversation_preference a
    ON a.conversation_id = m.conversation_id AND a.user_id = p.user_id
WHERE a.enabled IS NULL;

DO $$
DECLARE problem record;
BEGIN
    SELECT * INTO problem FROM (
        SELECT m.conversation_id, m.project_id, CASE
            WHEN m.position IS NULL THEN 'repair the published activity order'
            WHEN NOT EXISTS (SELECT FROM language_owners o WHERE o.project_id = m.project_id)
                THEN 'restore active project ownership'
            WHEN EXISTS (
                SELECT FROM project_external_organization e
                WHERE e.project_id = m.project_id AND e.deleted_at IS NOT NULL AND (
                    EXISTS (SELECT FROM project_contact c WHERE c.external_organization_id = e.id AND c.deleted_at IS NULL)
                    OR EXISTS (SELECT FROM project_organization_attribution t
                               WHERE t.external_organization_id = e.id AND t.deleted_at IS NULL)
                )
            ) THEN 'reconcile contacts and credits with retired external organizations'
            WHEN EXISTS (SELECT FROM survey_config s WHERE s.project_id = m.project_id)
                OR EXISTS (SELECT FROM prioritization_ranking_source r
                           WHERE r.conversation_id = m.conversation_id AND r.project_id IS NOT NULL)
                THEN 'reconcile project survey history and ranking sources'
            WHEN EXISTS (SELECT FROM participant_moderation b WHERE b.lifted_at IS NULL
                         AND b.restriction IS NOT NULL AND b.project_id = m.project_id
                         AND (b.project_wide OR b.conversation_id = m.conversation_id))
                THEN 'preserve active participant restrictions before moving'
            WHEN EXISTS (
                SELECT FROM conversation_email_update_delivery d
                WHERE d.project_id = m.project_id AND d.status IN ('preparing', 'queued', 'sending', 'stopping')
            ) THEN 'drain in-flight project email deliveries before retrying'
            WHEN EXISTS (
                SELECT FROM language_inherited_subscriptions i
                WHERE i.conversation_id = m.conversation_id AND i.decision = 'review'
            ) THEN 'review inherited email opt-ins before splitting this project'
            WHEN EXISTS (
                SELECT FROM conversation_email_update_user_conversation_preference c
                JOIN "user" u ON u.id = c.user_id AND NOT u.is_deleted
                JOIN conversation_email_update_recipient r ON r.user_id = c.user_id AND r.kind = 'participant'
                JOIN conversation_email_update_delivery d ON d.id = r.delivery_id AND d.project_id = m.project_id
                JOIN conversation_email_update e ON e.id = d.update_id AND e.scope_kind = 'listed_project'
                JOIN conversation_email_update_delivery_attempt a ON a.recipient_id = r.id
                JOIN conversation_email_update_action_token t ON t.attempt_public_id = a.public_id
                WHERE c.conversation_id = m.conversation_id AND c.enabled
                  AND d.participant_preference_scope = 'project'
                  AND t.action = 'unsubscribe_project' AND t.expires_at > now()
            ) THEN 'wait for project unsubscribe tokens covering explicit activity opt-ins to expire or preserve their scope'
            WHEN EXISTS (
                SELECT FROM conversation_link l
                JOIN conversation other ON other.id = CASE WHEN l.target_conversation_id = m.conversation_id
                    THEN l.source_conversation_id ELSE l.target_conversation_id END
                LEFT JOIN language_moves peer ON peer.conversation_id = other.id
                WHERE m.conversation_id IN (l.target_conversation_id, l.source_conversation_id)
                  AND other.project_id = m.project_id AND peer.group_id IS DISTINCT FROM m.group_id
            ) THEN 'keep linked activities together by reconciling visibility and language policies'
            WHEN EXISTS (
                SELECT FROM conversation_draft d
                LEFT JOIN conversation_draft origin ON origin.published_conversation_id = m.conversation_id
                WHERE d.project_id = m.project_id AND d.deleted_at IS NULL AND d.published_at IS NULL
                  AND (d.content #>> '{linkedConversation,sourceConversationSlugId}' = m.slug_id
                       OR d.content ->> 'sourceDraftSlugId' = origin.slug_id
                       OR EXISTS (SELECT FROM mapping_generation g
                                  WHERE g.draft_id = d.id AND g.source_id = m.conversation_id))
            ) THEN 'resolve draft links to the moving activity'
        END AS reason
        FROM language_moves m
    ) issues WHERE reason IS NOT NULL LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Cannot preserve language policy for activity % in project %: %',
            problem.conversation_id, problem.project_id, problem.reason;
    END IF;
END $$;

CREATE TEMP TABLE language_projects ON COMMIT DROP AS
WITH groups AS (
    SELECT DISTINCT group_id, project_id, visibility, enabled, targets FROM language_moves
), preferences AS (
    SELECT project_id,
           CASE WHEN count(DISTINCT personal_language) = 1 THEN min(personal_language) END AS personal,
           CASE WHEN count(DISTINCT organization_language) = 1 THEN min(organization_language) END AS organization
    FROM language_owners GROUP BY project_id
), named AS (
    SELECT g.*, CASE
        WHEN personal = ANY(targets) OR (NOT enabled AND personal IS NOT NULL) THEN personal
        WHEN organization = ANY(targets) OR (NOT enabled AND organization IS NOT NULL) THEN organization
        WHEN 'en' = ANY(targets) OR NOT enabled THEN 'en'
        ELSE targets[1]
    END AS base
    FROM groups g JOIN preferences USING (project_id)
), titles(code, listed, unlisted) AS (
    VALUES
        ('ar', 'الأنشطة المُدرجة', 'الأنشطة غير المُدرجة'),
        ('de', 'Gelistete Aktivitäten', 'Nicht gelistete Aktivitäten'),
        ('en', 'Listed activities', 'Unlisted activities'),
        ('es', 'Actividades listadas', 'Actividades no listadas'),
        ('fa', 'فعالیت‌های فهرست‌شده', 'فعالیت‌های فهرست‌نشده'),
        ('fr', 'Activités référencées', 'Activités non référencées'),
        ('he', 'פעילויות שמופיעות ברשימה', 'פעילויות שלא מופיעות ברשימה'),
        ('hi', 'सूचीबद्ध गतिविधियाँ', 'गैर-सूचीबद्ध गतिविधियाँ'),
        ('ja', '一覧に掲載されたアクティビティ', '一覧に掲載されていないアクティビティ'),
        ('ky', 'Тизмеге киргизилген иш-чаралар', 'Тизмеге киргизилбеген иш-чаралар'),
        ('ru', 'Активности в каталоге', 'Активности вне каталога'),
        ('zh-Hans', '已列出的活动', '未列出的活动'),
        ('zh-Hant', '已列出的活動', '未列出的活動')
)
SELECT n.*, nextval(pg_get_serial_sequence('project', 'id'))::integer AS new_id,
       CASE WHEN visibility = 'listed' THEN listed ELSE unlisted END ||
       CASE WHEN enabled THEN ' (' || array_to_string(targets, ', ') || ')' ELSE '' END AS title
FROM named n LEFT JOIN titles ON code = base;

INSERT INTO project (
    id, slug, title, directory_visibility, auto_provisioned_for_organization_id,
    dynamic_translation_enabled, pre_moderation_enabled, participation_mode,
    conversation_email_update_default_enabled, conversation_email_update_default_updated_at,
    conversation_email_update_default_updated_by_user_id
) OVERRIDING SYSTEM VALUE
SELECT s.new_id, 'project-' || gen_random_uuid()::text, s.title, s.visibility,
       p.auto_provisioned_for_organization_id, s.enabled, p.pre_moderation_enabled, p.participation_mode,
       p.conversation_email_update_default_enabled, p.conversation_email_update_default_updated_at,
       p.conversation_email_update_default_updated_by_user_id
FROM language_projects s JOIN project p ON p.id = s.project_id;

INSERT INTO project_public_slug (slug, project_id, is_current)
SELECT p.slug, p.id, true FROM project p JOIN language_projects s ON s.new_id = p.id;

WITH content AS (
    INSERT INTO project_content (project_id, title, body_plain_text, source_language_code)
    SELECT new_id, title, '', base::spoken_language_code FROM language_projects
    RETURNING project_id, id
)
UPDATE project p SET current_content_id = c.id FROM content c WHERE p.id = c.project_id;

INSERT INTO project_translation_target_language (project_id, language_code)
SELECT s.new_id, code::display_language_code
FROM language_projects s CROSS JOIN LATERAL unnest(s.targets) code WHERE code <> s.base;

INSERT INTO project_organization_ownership (project_id, organization_id)
SELECT s.new_id, o.organization_id FROM language_projects s JOIN language_owners o USING (project_id);

CREATE TEMP TABLE language_affiliations ON COMMIT DROP AS
SELECT e.id AS original_id, s.new_id AS project_id,
       nextval(pg_get_serial_sequence('project_external_organization', 'id'))::integer AS new_id
FROM language_projects s JOIN project_external_organization e USING (project_id)
WHERE e.deleted_at IS NULL;

INSERT INTO project_external_organization (
    id, project_id, display_name, default_language_code, description,
    image_path, is_full_image_path, logo_media_asset_id, website_url
) OVERRIDING SYSTEM VALUE
SELECT a.new_id, a.project_id, e.display_name, e.default_language_code, e.description,
       e.image_path, e.is_full_image_path, e.logo_media_asset_id, e.website_url
FROM language_affiliations a JOIN project_external_organization e ON e.id = a.original_id;

INSERT INTO project_external_organization_localization (
    external_organization_id, language_code, display_name, description, website_url, image_path, is_full_image_path
)
SELECT a.new_id, l.language_code, l.display_name, l.description, l.website_url, l.image_path, l.is_full_image_path
FROM language_affiliations a JOIN project_external_organization_localization l ON l.external_organization_id = a.original_id
WHERE l.deleted_at IS NULL;

INSERT INTO project_organization_attribution (project_id, role, sort_order, organization_id, external_organization_id)
SELECT s.new_id, t.role, t.sort_order, t.organization_id, a.new_id
FROM language_projects s JOIN project_organization_attribution t USING (project_id)
LEFT JOIN language_affiliations a ON a.original_id = t.external_organization_id AND a.project_id = s.new_id
WHERE t.deleted_at IS NULL AND (t.organization_id IS NOT NULL OR a.new_id IS NOT NULL);

INSERT INTO project_contact (
    project_id, first_name, last_name, role_label, email, website_url,
    image_path, is_full_image_path, organization_id, external_organization_id
)
SELECT s.new_id, c.first_name, c.last_name, c.role_label, c.email, c.website_url,
       c.image_path, c.is_full_image_path, c.organization_id, a.new_id
FROM language_projects s JOIN project_contact c USING (project_id)
LEFT JOIN language_affiliations a ON a.original_id = c.external_organization_id AND a.project_id = s.new_id
WHERE c.deleted_at IS NULL;

INSERT INTO conversation_email_update_scope_safety_block (target_kind, project_id, reason, created_by_user_id)
SELECT 'project', s.new_id, b.reason, b.created_by_user_id
FROM language_projects s JOIN conversation_email_update_scope_safety_block b USING (project_id)
WHERE b.target_kind = 'project' AND b.lifted_at IS NULL;

INSERT INTO conversation_email_update_user_project_preference (
    user_id, project_id, enabled, choice_at, choice_source
)
SELECT i.user_id, s.new_id, true, p.choice_at, p.choice_source
FROM language_inherited_subscriptions i
JOIN language_projects s USING (group_id)
JOIN conversation_email_update_user_project_preference p
    ON p.project_id = s.project_id AND p.user_id = i.user_id
WHERE i.decision = 'copy_to_test_project';

UPDATE conversation c SET project_id = s.new_id
FROM language_moves m JOIN language_projects s USING (group_id)
WHERE c.id = m.conversation_id;

UPDATE project_conversation_order o SET activity_order = ordered.keys
FROM (
    SELECT s.new_id, array_agg('published:' || m.slug_id ORDER BY m.position) AS keys
    FROM language_moves m JOIN language_projects s USING (group_id)
    GROUP BY s.new_id
) ordered WHERE o.project_id = ordered.new_id;

DO $$
BEGIN
    PERFORM refresh_project_activity_order(new_id, true) FROM language_projects;
    IF EXISTS (
        SELECT FROM language_moves m JOIN language_projects s USING (group_id)
        LEFT JOIN conversation_project_assignment a ON a.project_id = s.new_id AND a.conversation_id = m.conversation_id
        LEFT JOIN project_conversation_position p ON p.project_id = s.new_id AND p.conversation_id = m.conversation_id
        WHERE a.conversation_id IS NULL OR p.position IS NULL
    ) THEN
        RAISE EXCEPTION 'Verify project assignment and order triggers from V0100.1 and V0128 before splitting activities';
    END IF;
END $$;
