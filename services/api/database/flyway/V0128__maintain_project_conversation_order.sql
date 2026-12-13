SET LOCAL lock_timeout = '5s';

-- Keep the initial population and trigger installation in the same write fence.
LOCK TABLE conversation, conversation_link, conversation_draft,
    project_conversation_order, project_conversation_position IN SHARE ROW EXCLUSIVE MODE;

CREATE FUNCTION repair_project_conversation_order(ordered_project_id integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    member_ids integer[];
    source_ids integer[];
    placed_ids integer[] := '{}';
    changed boolean;
    i integer;
BEGIN
    IF NOT EXISTS (
        SELECT FROM project_conversation_position target
        JOIN conversation_link link ON link.target_conversation_id = target.conversation_id
        JOIN project_conversation_position source ON source.conversation_id = link.source_conversation_id
        WHERE target.project_id = ordered_project_id AND source.project_id = ordered_project_id
          AND target.position <= source.position
    ) THEN RETURN; END IF;

    SELECT array_agg(target.conversation_id ORDER BY target.position),
           array_agg(source.conversation_id ORDER BY target.position)
    INTO member_ids, source_ids
    FROM project_conversation_position target
    LEFT JOIN conversation_link link ON link.target_conversation_id = target.conversation_id
    LEFT JOIN project_conversation_position source
        ON source.conversation_id = link.source_conversation_id
        AND source.project_id = target.project_id AND source.position IS NOT NULL
    WHERE target.project_id = ordered_project_id AND target.position IS NOT NULL;

    -- Place the earliest remaining row whose source has already been placed.
    -- Unrelated rows keep their relative order.
    WHILE cardinality(placed_ids) < cardinality(member_ids) LOOP
        changed := false;
        FOR i IN 1..cardinality(member_ids) LOOP
            IF NOT (member_ids[i] = ANY(placed_ids))
                AND (source_ids[i] IS NULL OR source_ids[i] = ANY(placed_ids)) THEN
                placed_ids := array_append(placed_ids, member_ids[i]);
                changed := true;
                EXIT;
            END IF;
        END LOOP;
        IF NOT changed THEN
            RAISE EXCEPTION 'Cycle in published project conversation links';
        END IF;
    END LOOP;

    UPDATE project_conversation_position AS member
    SET position = ordered.ordinal - 1
    FROM unnest(placed_ids) WITH ORDINALITY AS ordered(id, ordinal)
    WHERE member.conversation_id = ordered.id
      AND member.position IS DISTINCT FROM ordered.ordinal - 1;
END;
$$;

INSERT INTO project_conversation_order (project_id)
SELECT id FROM project;

INSERT INTO project_conversation_position (conversation_id, project_id, position)
SELECT c.id, c.project_id,
       row_number() OVER (PARTITION BY c.project_id ORDER BY
           (c.is_indexed AND p.directory_visibility = 'listed' AND p.deleted_at IS NULL) DESC,
           c.created_at DESC, c.id DESC) - 1
FROM conversation c JOIN project p ON p.id = c.project_id
WHERE c.deleted_at IS NULL AND c.current_content_id IS NOT NULL AND NOT c.is_importing;

CREATE FUNCTION maintain_project_conversation_membership()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    previous_project integer;
    next_project integer;
    member_id integer;
    affected_project integer;
BEGIN
    IF TG_OP <> 'INSERT' AND OLD.deleted_at IS NULL
        AND OLD.current_content_id IS NOT NULL AND NOT OLD.is_importing THEN
        previous_project := OLD.project_id;
        member_id := OLD.id;
    END IF;
    IF TG_OP <> 'DELETE' AND NEW.deleted_at IS NULL
        AND NEW.current_content_id IS NOT NULL AND NOT NEW.is_importing THEN
        next_project := NEW.project_id;
        member_id := NEW.id;
    END IF;
    IF previous_project IS NOT DISTINCT FROM next_project THEN RETURN NULL; END IF;

    -- Take both order locks in a consistent order when transferring a row.
    FOR affected_project IN
        SELECT id FROM project WHERE id IN (previous_project, next_project) ORDER BY id
    LOOP
        INSERT INTO project_conversation_order (project_id, revision)
        VALUES (affected_project, 1)
        ON CONFLICT (project_id) DO UPDATE
        SET revision = project_conversation_order.revision + 1;
    END LOOP;

    IF next_project IS NULL THEN
        UPDATE project_conversation_position SET position = NULL WHERE conversation_id = member_id;
    ELSE
        INSERT INTO project_conversation_position (conversation_id, project_id, position)
        SELECT member_id, next_project, coalesce(max(position) + 1, 0)
        FROM project_conversation_position WHERE project_id = next_project AND position IS NOT NULL
        ON CONFLICT (conversation_id) DO UPDATE
        SET project_id = EXCLUDED.project_id, position = EXCLUDED.position;
        PERFORM repair_project_conversation_order(next_project);
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER maintain_project_conversation_membership
AFTER INSERT OR DELETE OR UPDATE OF project_id, deleted_at, current_content_id, is_importing
ON conversation FOR EACH ROW EXECUTE FUNCTION maintain_project_conversation_membership();

CREATE FUNCTION maintain_project_conversation_link_order()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_target_id integer;
    new_target_id integer;
    ordered_project_id integer;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.source_conversation_id IS NOT DISTINCT FROM OLD.source_conversation_id
        AND NEW.target_conversation_id IS NOT DISTINCT FROM OLD.target_conversation_id THEN
        RETURN NULL;
    END IF;
    IF TG_OP <> 'INSERT' THEN old_target_id := OLD.target_conversation_id; END IF;
    IF TG_OP <> 'DELETE' THEN new_target_id := NEW.target_conversation_id; END IF;

    -- Prevent a concurrent transfer from moving the target to a different
    -- sequence between resolving its membership and locking the order.
    PERFORM id FROM conversation
    WHERE id IN (old_target_id, new_target_id) ORDER BY id FOR NO KEY UPDATE;
    FOR ordered_project_id IN
        SELECT DISTINCT project_id FROM project_conversation_position
        WHERE conversation_id IN (old_target_id, new_target_id) AND position IS NOT NULL
        ORDER BY project_id
    LOOP
        UPDATE project_conversation_order SET revision = revision + 1
        WHERE project_id = ordered_project_id;
        PERFORM repair_project_conversation_order(ordered_project_id);
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE TRIGGER maintain_project_conversation_link_order
AFTER INSERT OR DELETE OR UPDATE OF source_conversation_id, target_conversation_id
ON conversation_link FOR EACH ROW EXECUTE FUNCTION maintain_project_conversation_link_order();

-- Serialize with public membership and management saves before reading members.
CREATE FUNCTION refresh_project_activity_order(
    ordered_project_id integer,
    sync_positions boolean,
    publishing boolean DEFAULT false,
    initializing boolean DEFAULT false
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    previous_keys text[];
    member_keys text[];
    source_slots integer[];
    needs_repair boolean;
    placed boolean[];
    result_keys text[] := '{}';
    i integer;
    found_next boolean;
BEGIN
    SELECT activity_order INTO previous_keys
    FROM project_conversation_order WHERE project_id = ordered_project_id
    FOR NO KEY UPDATE;
    IF NOT FOUND THEN RETURN; END IF;

    WITH previous AS (
        SELECT * FROM unnest(previous_keys) WITH ORDINALITY AS entry(key, slot)
    ), members AS (
        -- Publication creates the public member and link before clearing the
        -- draft. Prefer the draft's slot to the newly appended public slot.
        SELECT 'published:' || c.slug_id AS key,
               'published:' || source.slug_id AS source_key,
               'draft:' || origin.slug_id AS replaced_key,
               p.position, NULL::timestamp AS created_at, NULL::uuid AS draft_id
        FROM project_conversation_position p
        JOIN conversation c ON c.id = p.conversation_id
        LEFT JOIN conversation_link link ON link.target_conversation_id = c.id
        LEFT JOIN conversation source ON source.id = link.source_conversation_id
        LEFT JOIN conversation_draft origin ON publishing
            AND origin.published_conversation_id = c.id AND origin.project_id = p.project_id
        WHERE p.project_id = ordered_project_id AND p.position IS NOT NULL
        UNION ALL
        SELECT 'draft:' || d.slug_id,
               coalesce('published:' || (d.content #>> '{linkedConversation,sourceConversationSlugId}'),
                        'published:' || started.slug_id,
                        'draft:' || planned.slug_id),
               NULL, NULL, d.created_at, d.id
        FROM conversation_draft d
        LEFT JOIN conversation_draft planned
            ON planned.slug_id = d.content ->> 'sourceDraftSlugId'
            AND planned.project_id = d.project_id AND planned.deleted_at IS NULL
        LEFT JOIN conversation started ON started.id = planned.published_conversation_id
        WHERE d.project_id = ordered_project_id AND d.deleted_at IS NULL AND d.published_at IS NULL
    ), ranked AS (
        SELECT m.key, m.source_key, row_number() OVER (
            ORDER BY coalesce(replaced.slot, existing.slot), m.position, m.created_at DESC, m.draft_id DESC
        )::integer AS slot
        FROM members m
        LEFT JOIN previous existing ON existing.key = m.key
        LEFT JOIN previous replaced ON replaced.key = m.replaced_key
    )
    -- Only sources in the same active sequence impose a constraint.
    SELECT array_agg(target.key ORDER BY target.slot),
           array_agg(source.slot ORDER BY target.slot),
           bool_or(source.slot >= target.slot)
    INTO member_keys, source_slots, needs_repair
    FROM ranked target LEFT JOIN ranked source ON source.key = target.source_key;

    IF needs_repair THEN
        -- Take the earliest eligible remaining member.
        placed := array_fill(false, ARRAY[cardinality(member_keys)]);
        WHILE cardinality(result_keys) < cardinality(member_keys) LOOP
            found_next := false;
            FOR i IN 1..cardinality(member_keys) LOOP
                IF NOT placed[i] AND (source_slots[i] IS NULL OR placed[source_slots[i]]) THEN
                    placed[i] := true;
                    result_keys := array_append(result_keys, member_keys[i]);
                    found_next := true;
                    EXIT;
                END IF;
            END LOOP;
            IF NOT found_next THEN
                RAISE EXCEPTION 'Cycle in project activity links';
            END IF;
        END LOOP;
    ELSE
        result_keys := coalesce(member_keys, '{}');
    END IF;

    IF sync_positions THEN
        -- Number after filtering out drafts. Also close gaps left by removals.
        WITH projected AS (
            SELECT split_part(key, ':', 2) AS slug_id, row_number() OVER (ORDER BY slot) - 1 AS position
            FROM unnest(result_keys) WITH ORDINALITY AS entry(key, slot)
            WHERE key LIKE 'published:%'
        )
        UPDATE project_conversation_position p
        SET position = projected.position
        FROM conversation c JOIN projected ON projected.slug_id = c.slug_id
        WHERE p.project_id = ordered_project_id AND p.position IS NOT NULL
          AND p.conversation_id = c.id AND p.position <> projected.position;
    END IF;

    -- Source changes invalidate a pending save even when no member moved.
    UPDATE project_conversation_order
    SET activity_order = result_keys,
        management_revision = management_revision + CASE WHEN initializing THEN 0 ELSE 1 END
    WHERE project_id = ordered_project_id;
END;
$$;

-- The per-project refresh needs the newly populated project_id distribution.
-- Without it PostgreSQL can scan every conversation once per project on restores.
ANALYZE project_conversation_position;

-- Repair links once for both projections before any cursors can exist.
-- Empty projects already have the correct default. Avoid rewriting those
-- rows and returning a result per project to Flyway.
DO $$
BEGIN
    PERFORM refresh_project_activity_order(project_id, true, initializing => true)
    FROM (
        SELECT project_id FROM project_conversation_position
        UNION
        SELECT project_id FROM conversation_draft WHERE deleted_at IS NULL AND published_at IS NULL
    ) members;
END;
$$;

CREATE FUNCTION maintain_mixed_conversation_membership()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    previous_project integer;
    next_project integer;
    affected_project integer;
BEGIN
    IF TG_OP <> 'INSERT' AND OLD.deleted_at IS NULL
        AND OLD.current_content_id IS NOT NULL AND NOT OLD.is_importing THEN
        previous_project := OLD.project_id;
    END IF;
    IF TG_OP <> 'DELETE' AND NEW.deleted_at IS NULL
        AND NEW.current_content_id IS NOT NULL AND NOT NEW.is_importing THEN
        next_project := NEW.project_id;
    END IF;
    IF previous_project IS NOT DISTINCT FROM next_project THEN RETURN NULL; END IF;

    FOR affected_project IN
        SELECT project_id FROM project_conversation_order
        WHERE project_id IN (previous_project, next_project) ORDER BY project_id
    LOOP
        PERFORM refresh_project_activity_order(affected_project, true);
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE FUNCTION maintain_mixed_conversation_links()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    affected_project integer;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.source_conversation_id IS NOT DISTINCT FROM OLD.source_conversation_id
        AND NEW.target_conversation_id = OLD.target_conversation_id THEN RETURN NULL; END IF;

    -- The public link trigger already locked the targets and their order rows.
    FOR affected_project IN
        SELECT DISTINCT project_id FROM project_conversation_position
        WHERE conversation_id IN (OLD.target_conversation_id, NEW.target_conversation_id)
          AND position IS NOT NULL ORDER BY project_id
    LOOP
        PERFORM refresh_project_activity_order(affected_project, true);
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE FUNCTION maintain_mixed_draft_order()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    previous_project integer;
    next_project integer;
    affected_project integer;
    publishing boolean := false;
BEGIN
    -- A published draft still resolves planned links until its source is gone.
    IF TG_OP <> 'INSERT' AND OLD.deleted_at IS NULL
        AND (OLD.published_at IS NULL OR OLD.published_conversation_id IS NOT NULL) THEN
        previous_project := OLD.project_id;
    END IF;
    IF TG_OP <> 'DELETE' AND NEW.deleted_at IS NULL
        AND (NEW.published_at IS NULL OR NEW.published_conversation_id IS NOT NULL) THEN
        next_project := NEW.project_id;
    END IF;
    IF previous_project IS NOT DISTINCT FROM next_project THEN
        IF previous_project IS NULL THEN RETURN NULL; END IF;
        IF OLD.published_conversation_id IS NOT DISTINCT FROM NEW.published_conversation_id
            AND OLD.slug_id = NEW.slug_id
            AND (NEW.published_at IS NOT NULL OR (
                OLD.content ->> 'sourceDraftSlugId' IS NOT DISTINCT FROM NEW.content ->> 'sourceDraftSlugId'
                AND OLD.content #>> '{linkedConversation,sourceConversationSlugId}'
                    IS NOT DISTINCT FROM NEW.content #>> '{linkedConversation,sourceConversationSlugId}'
            )) THEN RETURN NULL; END IF;
        publishing := OLD.published_at IS NULL AND NEW.published_conversation_id IS NOT NULL;
    END IF;

    FOR affected_project IN
        SELECT id FROM project WHERE id IN (previous_project, next_project) ORDER BY id
    LOOP
        INSERT INTO project_conversation_order (project_id) VALUES (affected_project)
        ON CONFLICT DO NOTHING;
        PERFORM refresh_project_activity_order(
            affected_project, sync_positions => publishing, publishing => publishing
        );
    END LOOP;
    RETURN NULL;
END;
$$;

-- PostgreSQL runs same-event triggers alphabetically: run after both
-- maintain_project_conversation_* triggers. Management saves write directly
-- to the two order tables without re-entering these triggers.
CREATE TRIGGER maintain_project_mixed_membership
AFTER INSERT OR DELETE OR UPDATE OF project_id, deleted_at, current_content_id, is_importing
ON conversation FOR EACH ROW EXECUTE FUNCTION maintain_mixed_conversation_membership();

CREATE TRIGGER maintain_project_mixed_links
AFTER INSERT OR DELETE OR UPDATE OF source_conversation_id, target_conversation_id
ON conversation_link FOR EACH ROW EXECUTE FUNCTION maintain_mixed_conversation_links();

CREATE TRIGGER maintain_project_mixed_drafts
AFTER INSERT OR DELETE OR UPDATE OF project_id, deleted_at, published_at, published_conversation_id, slug_id, content
ON conversation_draft FOR EACH ROW EXECUTE FUNCTION maintain_mixed_draft_order();
