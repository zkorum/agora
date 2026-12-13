SET LOCAL lock_timeout = '5s';

-- Install the writer and reserve existing addresses in the same transaction.
LOCK TABLE organization IN SHARE ROW EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION allocate_initial_organization_handle(org organization) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    base text := org.slug;
    candidate text;
    suffix text := '';
    attempt bigint := 1;
BEGIN
    IF EXISTS (SELECT FROM organization_handle WHERE organization_id = org.id AND is_current) THEN
        RETURN;
    END IF;
    IF org.slug = 'user-' || replace(org.auto_provisioned_for_user_id::text, '-', '') THEN
        SELECT username INTO STRICT base FROM "user" WHERE id = org.auto_provisioned_for_user_id;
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

DO $$
DECLARE
    org organization;
BEGIN
    -- The active-only legacy unique index allows historical reuse. Without
    -- evidence of which organization published the address, don't redirect it.
    IF EXISTS (
        SELECT slug FROM organization
        WHERE slug IS DISTINCT FROM 'user-' || replace(auto_provisioned_for_user_id::text, '-', '')
        GROUP BY slug HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Review historical organization slug reuse before allocating public handles';
    END IF;

    -- First reserve *all* custom addresses, including recoverable rows.
    -- Then a collision among generated handles can safely take a suffix.
    FOR org IN SELECT * FROM organization
        ORDER BY (slug IS NOT DISTINCT FROM 'user-' || replace(auto_provisioned_for_user_id::text, '-', '')), id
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
