-- Read-only V0127 preview on V0118.2, before conversation.deleted_at exists.
-- Each mixed personal collection adds exactly one unlisted project.
WITH collections AS (
    SELECT p.id, p.directory_visibility AS current_visibility,
           u.id IS NOT NULL AND po.id IS NOT NULL AS personal,
           count(*) FILTER (WHERE c.is_indexed) AS public_count,
           count(*) FILTER (WHERE NOT c.is_indexed) AS private_count
    FROM project p
    LEFT JOIN organization o ON o.id = p.auto_provisioned_for_organization_id AND o.deleted_at IS NULL
    LEFT JOIN "user" u ON u.id = o.auto_provisioned_for_user_id AND NOT u.is_deleted
    LEFT JOIN project_organization_ownership po
        ON po.project_id = p.id AND po.organization_id = o.id AND po.deleted_at IS NULL
    LEFT JOIN conversation c ON c.project_id = p.id AND c.current_content_id IS NOT NULL AND NOT c.is_importing
    WHERE p.auto_provisioned_for_organization_id IS NOT NULL AND p.deleted_at IS NULL
    GROUP BY p.id, u.id, po.id
)
SELECT current_visibility,
       CASE WHEN NOT personal THEN 'other'
            WHEN public_count = 0 AND private_count = 0 THEN 'empty'
            WHEN public_count = 0 THEN 'private only'
            WHEN private_count = 0 THEN 'public only'
            ELSE 'mixed' END AS collection,
       CASE WHEN personal AND public_count = 0 AND private_count > 0
            THEN 'unlisted' ELSE 'listed' END AS original_visibility,
       count(*) AS original_projects,
       count(*) FILTER (WHERE personal AND public_count > 0 AND private_count > 0) AS new_unlisted_projects,
       sum(CASE WHEN personal AND public_count > 0 THEN private_count ELSE 0 END) AS activities_to_move
FROM collections
GROUP BY 1, 2, 3
ORDER BY 1, 2;
