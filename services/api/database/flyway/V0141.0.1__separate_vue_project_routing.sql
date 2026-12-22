SET LOCAL lock_timeout = '5s';
LOCK TABLE project, project_organization_ownership, conversation, conversation_import, conversation_draft IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
    IF EXISTS (SELECT FROM conversation_import WHERE status = 'processing')
       OR EXISTS (SELECT FROM conversation WHERE is_importing AND deleted_at IS NULL) THEN
        RAISE EXCEPTION 'Drain pending imports before retiring activity language overrides';
    END IF;
    IF EXISTS (
        SELECT FROM conversation_draft WHERE deleted_at IS NULL AND published_at IS NULL
          AND content->>'languageSettingsSource' = 'conversation_override'
    ) THEN
        RAISE EXCEPTION 'Resolve active draft language overrides before switching to project languages';
    END IF;
END $$;

UPDATE project p
SET legacy_vue_default_for_organization_id = p.auto_provisioned_for_organization_id
WHERE p.deleted_at IS NULL AND p.auto_provisioned_for_organization_id IS NOT NULL
  AND EXISTS (
    SELECT FROM project_organization_ownership po
    JOIN organization o ON o.id = po.organization_id AND o.deleted_at IS NULL
    WHERE po.project_id = p.id AND po.organization_id = p.auto_provisioned_for_organization_id
      AND po.deleted_at IS NULL
  );

CREATE OR REPLACE FUNCTION release_vue_project_shortcut() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE project p SET legacy_vue_default_for_organization_id = NULL
    WHERE p.id = OLD.project_id AND p.legacy_vue_default_for_organization_id = OLD.organization_id
      AND NOT EXISTS (
          SELECT FROM project_organization_ownership po
          WHERE po.project_id = OLD.project_id AND po.organization_id = OLD.organization_id
            AND po.deleted_at IS NULL
      );
    RETURN NULL;
END $$;

CREATE TEMP TABLE split_origins ON COMMIT DROP AS
    SELECT DISTINCT child.id, parent.legacy_vue_default_for_organization_id AS organization_id
    FROM project child
    JOIN conversation_project_assignment moved ON moved.project_id = child.id
        AND moved.first_assigned_at = child.created_at
    JOIN conversation_project_assignment previous ON previous.conversation_id = moved.conversation_id
        AND previous.project_id <> child.id AND previous.first_assigned_at <= moved.first_assigned_at
    JOIN project parent ON parent.id = previous.project_id AND parent.deleted_at IS NULL
    JOIN organization o ON o.id = parent.legacy_vue_default_for_organization_id
        AND o.auto_provisioned_for_user_id IS NOT NULL
    JOIN project_organization_ownership po ON po.project_id = child.id AND po.organization_id = o.id
        AND po.deleted_at IS NULL AND po.created_at = child.created_at
    WHERE child.deleted_at IS NULL
      AND child.auto_provisioned_for_organization_id IS NULL
      AND EXISTS (
          SELECT FROM project_content pc WHERE pc.project_id = child.id
            AND pc.created_at = child.created_at AND pc.title IN (
                'الأنشطة غير المُدرجة', 'Nicht gelistete Aktivitäten', 'Unlisted activities',
                'Actividades no listadas', 'فعالیت‌های فهرست‌نشده', 'Activités non référencées',
                'פעילויות שלא מופיעות ברשימה', 'गैर-सूचीबद्ध गतिविधियाँ', '一覧に掲載されていないアクティビティ',
                'Тизмеге киргизилбеген иш-чаралар', 'Активности вне каталога',
                '未列出的活动', '未列出的活動'
            )
      );

DO $$
BEGIN
    IF EXISTS (SELECT FROM split_origins GROUP BY id HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Review conflicting original owners for historical project splits';
    END IF;
END $$;

UPDATE project p SET auto_provisioned_for_organization_id = s.organization_id
FROM split_origins s WHERE p.id = s.id;
