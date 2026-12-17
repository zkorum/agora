SET LOCAL lock_timeout = '5s';

-- Install the writer and reserve existing addresses in the same transaction.
LOCK TABLE organization IN SHARE ROW EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION allocate_initial_organization_handle(org organization) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    base text := org.slug;
    imported boolean;
    candidate text;
    suffix text := '';
    attempt bigint := 1;
BEGIN
    IF EXISTS (SELECT FROM organization_handle WHERE organization_id = org.id AND is_current) THEN
        RETURN;
    END IF;
    IF org.slug = 'user-' || replace(org.auto_provisioned_for_user_id::text, '-', '') THEN
        SELECT username, is_imported INTO STRICT base, imported
        FROM "user" WHERE id = org.auto_provisioned_for_user_id;
        -- Legacy imports received personal organizations, not public profiles.
        IF imported THEN RETURN; END IF;
    END IF;
    LOOP
        candidate := rtrim(left(base, 65 - length(suffix)), '-') || suffix;
        INSERT INTO organization_handle (handle, organization_id, is_current)
        VALUES (candidate, org.id, true)
        ON CONFLICT (handle) DO NOTHING;
        IF FOUND THEN RETURN; END IF;
        attempt := attempt + 1;
        suffix := '-' || attempt::text;
    END LOOP;
END;
$$;

-- Vue allowed reuse after deletion. Reserve each distinct custom address
-- before assigning suffixes, so a duplicate cannot take e.g. another org's
-- "river-2". Prefer the active owner, otherwise the most recently deleted.
INSERT INTO organization_handle (handle, organization_id, is_current)
SELECT DISTINCT ON (slug) slug, id, true
FROM organization
WHERE slug IS DISTINCT FROM 'user-' || replace(auto_provisioned_for_user_id::text, '-', '')
ORDER BY slug, deleted_at DESC NULLS FIRST, id;

DO $$
DECLARE
    org organization;
BEGIN
    -- Give active personal handles priority over retired duplicates.
    FOR org IN SELECT o.* FROM organization o
        WHERE NOT EXISTS (SELECT FROM organization_handle h WHERE h.organization_id = o.id AND h.is_current)
        ORDER BY o.deleted_at IS NOT NULL, o.id
    LOOP
        PERFORM allocate_initial_organization_handle(org);
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION organization_handle_after_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM allocate_initial_organization_handle(NEW);
    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER reserve_initial_organization_handle AFTER INSERT ON organization
FOR EACH ROW EXECUTE FUNCTION organization_handle_after_insert();
