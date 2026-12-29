SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF EXISTS (SELECT FROM organization GROUP BY left(slug_id, 7) HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate seven-character organization IDs. Resolve prefix collisions before upgrading.';
    END IF;
    IF EXISTS (SELECT FROM conversation_email_update GROUP BY left(slug_id, 7) HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate seven-character email update IDs. Resolve prefix collisions before upgrading.';
    END IF;
END;
$$;
