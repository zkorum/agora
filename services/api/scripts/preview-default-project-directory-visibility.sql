-- Read-only preview of the final V0134 listing on a V0118.2 database.
SELECT directory_visibility AS current_visibility, 'listed' AS proposed_visibility,
       count(*) AS project_count
FROM project
WHERE auto_provisioned_for_organization_id IS NOT NULL AND deleted_at IS NULL
GROUP BY directory_visibility
ORDER BY directory_visibility;
