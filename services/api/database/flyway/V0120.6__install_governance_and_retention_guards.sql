-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';

-- Deferred triggers protect new mutations, not preexisting orphan rows.
DO $$
BEGIN
    IF EXISTS (
        SELECT FROM organization o WHERE o.deleted_at IS NULL AND NOT EXISTS (
            SELECT FROM organization_membership m JOIN "user" u ON u.id = m.user_id
            WHERE m.organization_id = o.id AND m.deleted_at IS NULL
              AND m.role = 'admin' AND NOT u.is_deleted
        )
    ) THEN RAISE EXCEPTION 'Reconcile active organizations without an active Admin before governance rollout'; END IF;
    IF EXISTS (
        SELECT FROM project p WHERE p.deleted_at IS NULL AND NOT EXISTS (
            SELECT FROM project_organization_ownership po JOIN organization o ON o.id = po.organization_id
            WHERE po.project_id = p.id AND po.deleted_at IS NULL AND o.deleted_at IS NULL
        )
    ) THEN RAISE EXCEPTION 'Reconcile active projects without an active owner before governance rollout'; END IF;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION enforce_organization_admin()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (
        SELECT FROM organization o
        WHERE o.id = NEW.id AND o.deleted_at IS NULL
          AND NOT EXISTS (
              SELECT FROM organization_membership m
              JOIN "user" u ON u.id = m.user_id
              WHERE m.organization_id = o.id AND m.deleted_at IS NULL
                AND m.role = 'admin' AND NOT u.is_deleted
          )
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            CONSTRAINT = 'organization_active_admin_required',
            MESSAGE = 'organization_active_admin_required';
    END IF;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_project_owner()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (
        SELECT FROM project p
        WHERE p.id = NEW.id AND p.deleted_at IS NULL
          AND NOT EXISTS (
              SELECT FROM project_organization_ownership po
              JOIN organization o ON o.id = po.organization_id
              WHERE po.project_id = p.id AND po.deleted_at IS NULL
                AND o.deleted_at IS NULL
          )
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            CONSTRAINT = 'project_active_owner_required',
            MESSAGE = 'project_active_owner_required';
    END IF;
    RETURN NULL;
END;
$$;

-- Actual parent-row writes serialize changes and also fence stale REPEATABLE READ
-- snapshots. A count-only trigger or advisory lock alone would allow write skew.
-- The no-op assignment intentionally changes no business field or timestamp.
-- Application membership mutations prelock account -> organization -> membership
-- in these final write modes; SHARE prelocks would deadlock on trigger upgrades.
CREATE OR REPLACE FUNCTION fence_organization_membership()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_user_id uuid;
    new_user_id uuid;
    old_org_id integer;
    new_org_id integer;
    parent_id integer;
    account_id uuid;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        old_user_id := OLD.user_id;
        old_org_id := OLD.organization_id;
    END IF;
    IF TG_OP <> 'DELETE' THEN
        new_user_id := NEW.user_id;
        new_org_id := NEW.organization_id;
    END IF;
    FOR account_id IN
        SELECT DISTINCT id FROM "user"
        WHERE id IN (old_user_id, new_user_id) ORDER BY id
    LOOP
        UPDATE "user" SET id = id WHERE id = account_id;
    END LOOP;
    FOR parent_id IN
        SELECT DISTINCT id FROM organization
        WHERE id IN (old_org_id, new_org_id) ORDER BY id
    LOOP
        UPDATE organization SET slug = slug WHERE id = parent_id;
    END LOOP;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fence_account_organizations()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_id integer;
BEGIN
    IF NEW.is_deleted IS NOT DISTINCT FROM OLD.is_deleted THEN RETURN NEW; END IF;
    FOR parent_id IN
        SELECT DISTINCT organization_id FROM organization_membership
        WHERE user_id = NEW.id AND role = 'admin' AND deleted_at IS NULL
        ORDER BY organization_id
    LOOP
        UPDATE organization SET slug = slug WHERE id = parent_id;
    END LOOP;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fence_project_ownership()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_org_id integer;
    new_org_id integer;
    old_project_id integer;
    new_project_id integer;
    parent_id integer;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        old_org_id := OLD.organization_id;
        old_project_id := OLD.project_id;
    END IF;
    IF TG_OP <> 'DELETE' THEN
        new_org_id := NEW.organization_id;
        new_project_id := NEW.project_id;
    END IF;
    FOR parent_id IN
        SELECT DISTINCT id FROM organization
        WHERE id IN (old_org_id, new_org_id) ORDER BY id
    LOOP
        UPDATE organization SET slug = slug WHERE id = parent_id;
    END LOOP;
    FOR parent_id IN
        SELECT DISTINCT id FROM project
        WHERE id IN (old_project_id, new_project_id) ORDER BY id
    LOOP
        UPDATE project SET slug = slug WHERE id = parent_id;
    END LOOP;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fence_organization_projects()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_id integer;
BEGIN
    IF NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN RETURN NEW; END IF;
    FOR parent_id IN
        SELECT DISTINCT project_id FROM project_organization_ownership
        WHERE organization_id = NEW.id AND deleted_at IS NULL ORDER BY project_id
    LOOP
        UPDATE project SET slug = slug WHERE id = parent_id;
    END LOOP;
    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER organization_active_admin_required
AFTER INSERT OR UPDATE OF slug, deleted_at ON organization
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION enforce_organization_admin();

CREATE CONSTRAINT TRIGGER project_active_owner_required
AFTER INSERT OR UPDATE OF slug, deleted_at ON project
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION enforce_project_owner();

CREATE TRIGGER organization_membership_governance_fence
BEFORE INSERT OR DELETE OR UPDATE OF role, user_id, organization_id, deleted_at
ON organization_membership FOR EACH ROW
EXECUTE FUNCTION fence_organization_membership();

CREATE TRIGGER account_organization_governance_fence
BEFORE UPDATE OF is_deleted ON "user" FOR EACH ROW
EXECUTE FUNCTION fence_account_organizations();

CREATE TRIGGER project_ownership_governance_fence
BEFORE INSERT OR DELETE OR UPDATE OF project_id, organization_id, deleted_at
ON project_organization_ownership FOR EACH ROW
EXECUTE FUNCTION fence_project_ownership();

CREATE TRIGGER organization_project_governance_fence
BEFORE UPDATE OF deleted_at ON organization FOR EACH ROW
EXECUTE FUNCTION fence_organization_projects();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION protect_realtime_replay_boundary() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.last_delivery_id < OLD.last_delivery_id
       OR NEW.replay_floor_delivery_id < OLD.replay_floor_delivery_id THEN
        RAISE EXCEPTION 'realtime delivery boundaries cannot move backwards' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER protect_realtime_replay_boundary
BEFORE UPDATE ON realtime_event_dispatch_state
FOR EACH ROW EXECUTE FUNCTION protect_realtime_replay_boundary();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION bind_conversation_participant() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    scoped_conversation_id integer;
    account_id uuid;
    scoped_participant_id uuid;
BEGIN
    IF TG_TABLE_NAME = 'vote' THEN
        SELECT conversation_id INTO STRICT scoped_conversation_id FROM opinion WHERE id = NEW.opinion_id;
        account_id := NEW.author_id;
        IF TG_OP = 'UPDATE' AND NEW.author_id IS DISTINCT FROM OLD.author_id
           AND NEW.participant_id IS NOT DISTINCT FROM OLD.participant_id THEN
            NEW.participant_id := NULL;
        END IF;
    ELSE
        IF TG_OP = 'UPDATE' AND OLD.user_id IS NULL AND NEW.user_id IS NOT NULL THEN
            RAISE EXCEPTION 'detached historical membership cannot be reattached' USING ERRCODE = '23514';
        END IF;
        SELECT r.conversation_id INTO STRICT scoped_conversation_id
        FROM opinion_group_candidate c JOIN analysis_snapshot_result r ON r.id = c.snapshot_result_id
        WHERE c.id = NEW.candidate_id;
        account_id := NEW.user_id;
        IF account_id IS NULL THEN
            IF NEW.participant_id IS NULL OR NOT EXISTS (
                SELECT 1 FROM conversation_participant
                WHERE id = NEW.participant_id AND conversation_id = scoped_conversation_id
            ) THEN
                RAISE EXCEPTION 'detached membership requires its original participant' USING ERRCODE = '23514';
            END IF;
            IF TG_OP = 'UPDATE' AND NEW.participant_id IS DISTINCT FROM OLD.participant_id THEN
                RAISE EXCEPTION 'detachment cannot replace historical identity' USING ERRCODE = '23514';
            END IF;
            RETURN NEW;
        END IF;
        IF TG_OP = 'UPDATE' AND NEW.user_id IS DISTINCT FROM OLD.user_id
           AND NEW.participant_id IS NOT DISTINCT FROM OLD.participant_id THEN
            NEW.participant_id := NULL;
        END IF;
    END IF;
    SELECT id INTO scoped_participant_id FROM conversation_participant
    WHERE conversation_id = scoped_conversation_id AND user_id = account_id;
    IF scoped_participant_id IS NULL THEN
        INSERT INTO conversation_participant (conversation_id, user_id)
        VALUES (scoped_conversation_id, account_id)
        ON CONFLICT (conversation_id, user_id) DO UPDATE SET user_id = EXCLUDED.user_id
        RETURNING id INTO scoped_participant_id;
    END IF;
    IF NEW.participant_id IS NOT NULL AND NEW.participant_id <> scoped_participant_id THEN
        RAISE EXCEPTION 'participant does not match conversation/account' USING ERRCODE = '23514';
    END IF;
    NEW.participant_id := scoped_participant_id;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION protect_conversation_participant_association() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
       OR (NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
        RAISE EXCEPTION 'participant scope/account association is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER protect_conversation_participant_association
BEFORE UPDATE OF conversation_id, user_id ON conversation_participant
FOR EACH ROW EXECUTE FUNCTION protect_conversation_participant_association();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reject_retired_device_key() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM retired_device_key WHERE did_write = NEW.did_write) THEN
        RAISE EXCEPTION 'device signing key is retired' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER reject_retired_device_key
BEFORE INSERT OR UPDATE ON device
FOR EACH ROW EXECUTE FUNCTION reject_retired_device_key();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION enforce_comparison_source_binding()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.participant_id IS NULL THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'comparison_source_account_required';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
       OR (OLD.participant_id IS NULL AND NEW.participant_id IS DISTINCT FROM OLD.participant_id)
       OR (OLD.detached_at IS NOT NULL AND NEW.detached_at IS DISTINCT FROM OLD.detached_at) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'comparison_source_no_reattachment';
    END IF;
    IF OLD.participant_id IS NOT NULL AND NEW.participant_id IS NULL THEN
        IF NOT EXISTS (SELECT FROM "user" WHERE id = OLD.participant_id AND is_deleted AND purge_started_at IS NOT NULL)
           OR EXISTS (SELECT FROM conversation WHERE id = OLD.conversation_id AND is_closed AND closed_finalized_at IS NULL)
           OR EXISTS (SELECT FROM ranking_score WHERE user_weights_snapshot IS NOT NULL AND user_weights_snapshot <> 'null'::jsonb)
           OR EXISTS (
               SELECT FROM ranking_conversation_stats_snapshot snapshot
               WHERE snapshot.conversation_id = OLD.conversation_id AND snapshot.deleted_at IS NULL
                  AND NOT EXISTS (
                      SELECT FROM ranking_input_snapshot input
                      WHERE input.conversation_id = snapshot.conversation_id AND input.sealed_at IS NOT NULL
                        AND (input.stats_snapshot_id = snapshot.id OR input.id = snapshot.reused_input_snapshot_id)
                  )
           )
           OR EXISTS (
               SELECT FROM conversation scope
               JOIN ranking_conversation_config config ON config.id = scope.ranking_config_id
               WHERE scope.id = OLD.conversation_id AND config.current_ranking_score_id IS NOT NULL
                 AND NOT EXISTS (
                     SELECT FROM ranking_conversation_stats_snapshot snapshot
                      JOIN ranking_input_snapshot input ON input.conversation_id = snapshot.conversation_id
                        AND input.sealed_at IS NOT NULL
                        AND (input.stats_snapshot_id = snapshot.id OR input.id = snapshot.reused_input_snapshot_id)
                     WHERE snapshot.conversation_id = scope.id AND snapshot.deleted_at IS NULL
                       AND snapshot.ranking_score_id = config.current_ranking_score_id
                 )
           )
           OR NEW.ranking IS NOT NULL OR NEW.is_complete
           OR NEW.comparisons <> '[]'::jsonb
           OR EXISTS (SELECT FROM comparison_answer WHERE comparison_response_id = OLD.id AND deleted_at IS NULL)
           OR EXISTS (SELECT FROM comparison_user_entity_score WHERE comparison_response_id = OLD.id AND deleted_at IS NULL) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'comparison_source_unlink_not_ready';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER comparison_source_binding
BEFORE INSERT OR UPDATE OF participant_id, conversation_id, detached_at ON comparison_response
FOR EACH ROW EXECUTE FUNCTION enforce_comparison_source_binding();

-- Prepared captures commit before computation. Publication may attach a capture
-- once, but must not rewrite its numerical identity/provenance or move it later.
CREATE OR REPLACE FUNCTION enforce_ranking_input_binding()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' AND (NEW.sealed_at IS NOT NULL OR NEW.stats_snapshot_id IS NOT NULL) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_input_build_before_seal';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.id, NEW.conversation_id, NEW.comparison_method, NEW.scoring_input_revision,
            NEW.algorithm_version, NEW.solidago_version, NEW.pipeline_config, NEW.participant_count, NEW.item_count, NEW.answer_count, NEW.created_at)
           IS DISTINCT FROM
           (OLD.id, OLD.conversation_id, OLD.comparison_method, OLD.scoring_input_revision,
            OLD.algorithm_version, OLD.solidago_version, OLD.pipeline_config, OLD.participant_count, OLD.item_count, OLD.answer_count, OLD.created_at)
           OR (OLD.stats_snapshot_id IS NOT NULL AND NEW.stats_snapshot_id IS DISTINCT FROM OLD.stats_snapshot_id)
           OR (OLD.sealed_at IS NOT NULL AND NEW.sealed_at IS DISTINCT FROM OLD.sealed_at) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_input_immutable';
        END IF;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.sealed_at IS NULL AND NEW.sealed_at IS NOT NULL THEN
        IF (SELECT count(*) FROM ranking_input_participant WHERE input_snapshot_id = NEW.id) <> NEW.participant_count
           OR (SELECT count(*) FROM ranking_input_item WHERE input_snapshot_id = NEW.id) <> NEW.item_count
           OR (SELECT count(*) FROM ranking_input_answer WHERE input_snapshot_id = NEW.id) <> NEW.answer_count
           OR (SELECT count(DISTINCT participant_index) FROM ranking_input_answer WHERE input_snapshot_id = NEW.id) <> NEW.participant_count
           OR EXISTS (SELECT FROM ranking_input_participant WHERE input_snapshot_id = NEW.id AND participant_index >= NEW.participant_count)
           OR EXISTS (SELECT FROM ranking_input_item WHERE input_snapshot_id = NEW.id AND position >= NEW.item_count)
           OR EXISTS (
               SELECT FROM ranking_input_answer WHERE input_snapshot_id = NEW.id
               GROUP BY participant_index HAVING max(position) <> count(*) - 1
           )
           OR EXISTS (
               SELECT FROM ranking_input_answer answer,
                   unnest(answer.effective_candidate_set) candidate
               WHERE answer.input_snapshot_id = NEW.id AND NOT EXISTS (
                   SELECT FROM ranking_input_item item
                   WHERE item.input_snapshot_id = NEW.id AND item.item_slug_id = candidate
               )
           ) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_input_incomplete';
        END IF;
    END IF;
    IF NEW.stats_snapshot_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM ranking_conversation_stats_snapshot snapshot
        WHERE snapshot.id = NEW.stats_snapshot_id AND snapshot.conversation_id = NEW.conversation_id
           AND snapshot.scoring_input_revision = NEW.scoring_input_revision
           AND snapshot.reused_input_snapshot_id IS NULL
          AND NEW.sealed_at IS NOT NULL
          AND snapshot.participant_count = NEW.participant_count
          AND snapshot.vote_count = NEW.answer_count AND snapshot.item_count = NEW.item_count
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_input_publication_mismatch';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ranking_input_binding
BEFORE INSERT OR UPDATE ON ranking_input_snapshot
FOR EACH ROW EXECUTE FUNCTION enforce_ranking_input_binding();

-- Reuse is a new immutable publication reference, never a move of the sealed
-- capture or a reconstruction from today's private comparison responses.
CREATE OR REPLACE FUNCTION enforce_ranking_reused_input_binding()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.reused_input_snapshot_id IS DISTINCT FROM OLD.reused_input_snapshot_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_reused_input_immutable';
    END IF;
    IF NEW.reused_input_snapshot_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM ranking_input_snapshot input
        JOIN ranking_conversation_stats_snapshot source ON source.id = input.stats_snapshot_id
          AND source.conversation_id = input.conversation_id
        WHERE input.id = NEW.reused_input_snapshot_id
          AND input.conversation_id = NEW.conversation_id AND input.sealed_at IS NOT NULL
          AND source.id <> NEW.id AND source.reused_input_snapshot_id IS NULL
          AND NEW.is_closed AND input.scoring_input_revision < NEW.scoring_input_revision
          AND source.scoring_input_revision = input.scoring_input_revision
          AND NEW.ranking_score_id IS NOT DISTINCT FROM source.ranking_score_id
          AND NEW.item_count = input.item_count AND NEW.item_count = source.item_count
          AND NEW.vote_count = input.answer_count AND NEW.vote_count = source.vote_count
          AND NEW.participant_count = input.participant_count AND NEW.participant_count = source.participant_count
          AND NEW.total_item_count = source.total_item_count
          AND NEW.total_vote_count = source.total_vote_count
          AND NEW.total_participant_count = source.total_participant_count
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_reused_input_publication_mismatch';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ranking_stats_reused_input_binding
BEFORE INSERT OR UPDATE ON ranking_conversation_stats_snapshot
FOR EACH ROW EXECUTE FUNCTION enforce_ranking_reused_input_binding();

CREATE OR REPLACE FUNCTION reject_ranking_input_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_input_immutable';
END;
$$;
CREATE TRIGGER ranking_input_participant_immutable BEFORE UPDATE ON ranking_input_participant
FOR EACH ROW EXECUTE FUNCTION reject_ranking_input_update();
CREATE TRIGGER ranking_input_item_immutable BEFORE UPDATE ON ranking_input_item
FOR EACH ROW EXECUTE FUNCTION reject_ranking_input_update();
CREATE TRIGGER ranking_input_answer_immutable BEFORE UPDATE ON ranking_input_answer
FOR EACH ROW EXECUTE FUNCTION reject_ranking_input_update();

-- Serialize child insertion with sealing, including concurrent writers. A capture
-- commits whole and sealed before computation, not merely before publication.
CREATE OR REPLACE FUNCTION protect_ranking_input_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE capture_sealed_at timestamp;
BEGIN
    -- Transition tables check/lock each capture once per bulk statement, not once
    -- per task. A concurrent seal wins the lock or forces this insert to roll back.
    FOR capture_sealed_at IN
        SELECT input.sealed_at FROM ranking_input_snapshot input
        WHERE input.id IN (SELECT input_snapshot_id FROM inserted)
        ORDER BY input.id FOR NO KEY UPDATE
    LOOP
        IF capture_sealed_at IS NOT NULL THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_input_immutable';
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;
CREATE TRIGGER ranking_input_participant_build AFTER INSERT ON ranking_input_participant
REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION protect_ranking_input_insert();
CREATE TRIGGER ranking_input_item_build AFTER INSERT ON ranking_input_item
REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION protect_ranking_input_insert();
CREATE TRIGGER ranking_input_answer_build AFTER INSERT ON ranking_input_answer
REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION protect_ranking_input_insert();

CREATE OR REPLACE FUNCTION require_sealed_ranking_input()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT FROM ranking_input_snapshot WHERE id = NEW.id AND sealed_at IS NULL) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_input_seal_required';
    END IF;
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER ranking_input_seal_required
AFTER INSERT ON ranking_input_snapshot DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION require_sealed_ranking_input();

-- A future cleanup owner may remove unbound or tombstoned graphs, never evidence
-- still rooted in an active publication. This does not authorize a purge caller.
CREATE OR REPLACE FUNCTION protect_retained_ranking_input_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE capture_id uuid;
BEGIN
    IF TG_TABLE_NAME = 'ranking_input_snapshot' THEN capture_id := OLD.id;
    ELSE capture_id := OLD.input_snapshot_id;
    END IF;
    PERFORM id FROM ranking_input_snapshot WHERE id = capture_id FOR NO KEY UPDATE;
    IF EXISTS (
        SELECT FROM ranking_input_snapshot input
         JOIN ranking_conversation_stats_snapshot snapshot ON snapshot.conversation_id = input.conversation_id
           AND (snapshot.id = input.stats_snapshot_id OR snapshot.reused_input_snapshot_id = input.id)
         WHERE input.id = capture_id AND snapshot.deleted_at IS NULL
    ) OR EXISTS (
        SELECT FROM comparison_input_baseline baseline
        JOIN ranking_input_snapshot input ON input.id = baseline.input_snapshot_id
        JOIN ranking_conversation_stats_snapshot snapshot ON snapshot.conversation_id = input.conversation_id
          AND (snapshot.id = input.stats_snapshot_id OR snapshot.reused_input_snapshot_id = input.id)
        WHERE baseline.baseline_input_snapshot_id = capture_id AND snapshot.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ranking_input_retained';
    END IF;
    RETURN OLD;
END;
$$;
CREATE TRIGGER ranking_input_snapshot_retained BEFORE DELETE ON ranking_input_snapshot
FOR EACH ROW EXECUTE FUNCTION protect_retained_ranking_input_delete();
CREATE TRIGGER ranking_input_participant_retained BEFORE DELETE ON ranking_input_participant
FOR EACH ROW EXECUTE FUNCTION protect_retained_ranking_input_delete();
CREATE TRIGGER ranking_input_item_retained BEFORE DELETE ON ranking_input_item
FOR EACH ROW EXECUTE FUNCTION protect_retained_ranking_input_delete();
CREATE TRIGGER ranking_input_answer_retained BEFORE DELETE ON ranking_input_answer
FOR EACH ROW EXECUTE FUNCTION protect_retained_ranking_input_delete();

-- Legacy blobs have not been classified into an account-local scope. Do not let
-- absence of a resumable response bypass the shared provenance quarantine.
CREATE OR REPLACE FUNCTION protect_comparison_account_unlink()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF OLD.user_id IS NOT NULL AND NEW.user_id IS NULL AND EXISTS (
        SELECT FROM ranking_score WHERE user_weights_snapshot IS NOT NULL
          AND user_weights_snapshot <> 'null'::jsonb
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'legacy_comparison_account_context';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER comparison_account_unlink
BEFORE UPDATE OF user_id ON conversation_participant
FOR EACH ROW EXECUTE FUNCTION protect_comparison_account_unlink();

-- Certify derived captures before the worker publishes them.
CREATE OR REPLACE FUNCTION enforce_comparison_input_baseline()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    effective ranking_input_snapshot%ROWTYPE;
    baseline ranking_input_snapshot%ROWTYPE;
    mismatch boolean;
BEGIN
    PERFORM id FROM ranking_input_snapshot
    WHERE id IN (NEW.input_snapshot_id, NEW.baseline_input_snapshot_id)
    ORDER BY id FOR NO KEY UPDATE;
    IF EXISTS (
        SELECT FROM comparison_input_baseline WHERE input_snapshot_id = NEW.input_snapshot_id
    ) THEN
        IF EXISTS (
            SELECT FROM comparison_input_baseline WHERE input_snapshot_id = NEW.input_snapshot_id
              AND (baseline_input_snapshot_id, conversation_id)
                  IS DISTINCT FROM (NEW.baseline_input_snapshot_id, NEW.conversation_id)
        ) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'comparison_baseline_immutable';
        END IF;
        RETURN NEW;
    END IF;
    SELECT * INTO effective FROM ranking_input_snapshot WHERE id = NEW.input_snapshot_id;
    SELECT * INTO baseline FROM ranking_input_snapshot WHERE id = NEW.baseline_input_snapshot_id;
    IF effective.id IS NULL OR baseline.id IS NULL
       OR effective.stats_snapshot_id IS NOT NULL
       OR effective.sealed_at IS NULL OR baseline.sealed_at IS NULL
       OR effective.conversation_id <> NEW.conversation_id
       OR baseline.conversation_id <> NEW.conversation_id
       OR effective.comparison_method <> baseline.comparison_method
       OR baseline.scoring_input_revision > effective.scoring_input_revision
       OR (effective.algorithm_version, effective.solidago_version, effective.pipeline_config)
          IS DISTINCT FROM
          (baseline.algorithm_version, baseline.solidago_version, baseline.pipeline_config)
       OR effective.item_count > baseline.item_count
       OR effective.answer_count > baseline.answer_count
       OR effective.participant_count > baseline.participant_count THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'comparison_baseline_publication_mismatch';
    END IF;
    -- New certificates come from a complete source read while its private links
    -- still exist. Unlinking later changes eligibility, not this numerical proof.
    IF EXISTS (
        SELECT FROM ranking_input_snapshot input
        WHERE input.id IN (effective.id, baseline.id)
          AND (
              (SELECT count(*) FROM ranking_input_participant WHERE input_snapshot_id = input.id) <> input.participant_count
              OR (SELECT count(*) FROM ranking_input_item WHERE input_snapshot_id = input.id) <> input.item_count
              OR (SELECT count(*) FROM ranking_input_answer WHERE input_snapshot_id = input.id) <> input.answer_count
          )
    ) OR (SELECT count(*) FROM ranking_input_participant_eligibility
          WHERE input_snapshot_id = baseline.id AND user_id IS NOT NULL) <> baseline.participant_count THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'comparison_baseline_incomplete';
    END IF;
    IF effective.id = baseline.id THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (
        SELECT FROM comparison_input_baseline
        WHERE input_snapshot_id = baseline.id AND baseline_input_snapshot_id = baseline.id
    ) OR EXISTS (
        SELECT FROM ranking_input_item item
        WHERE item.input_snapshot_id = effective.id AND NOT EXISTS (
            SELECT FROM ranking_input_item source
            WHERE source.input_snapshot_id = baseline.id AND source.item_slug_id = item.item_slug_id
        )
    ) OR ARRAY(
        SELECT source.item_slug_id FROM ranking_input_item source
        WHERE source.input_snapshot_id = baseline.id AND EXISTS (
            SELECT FROM ranking_input_item item
            WHERE item.input_snapshot_id = effective.id AND item.item_slug_id = source.item_slug_id
        ) ORDER BY source.position
    ) IS DISTINCT FROM ARRAY(
        SELECT item_slug_id FROM ranking_input_item
        WHERE input_snapshot_id = effective.id ORDER BY position
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'comparison_baseline_incomplete';
    END IF;
    -- Project saved answers with the existing BWS/pairwise filtering rules.
    -- The account association is used only to check local index correspondence at
    -- capture time; no permanent account identity or synthetic preference is added.
    WITH projected AS (
        SELECT answer.participant_index,
            row_number() OVER (PARTITION BY answer.participant_index ORDER BY answer.position) - 1 AS position,
            answer.best_slug_id, answer.worst_slug_id, answer.candidate_set,
            ARRAY(
                SELECT candidate FROM unnest(answer.effective_candidate_set)
                    WITH ORDINALITY source(candidate, position)
                WHERE EXISTS (
                    SELECT FROM ranking_input_item item WHERE item.input_snapshot_id = effective.id
                      AND item.item_slug_id = candidate
                ) ORDER BY source.position
            ) AS effective_candidate_set
        FROM ranking_input_answer answer
        WHERE answer.input_snapshot_id = baseline.id
          AND EXISTS (
              SELECT FROM ranking_input_item item WHERE item.input_snapshot_id = effective.id
                AND item.item_slug_id = answer.best_slug_id
          )
          AND EXISTS (
              SELECT FROM ranking_input_item item WHERE item.input_snapshot_id = effective.id
                AND item.item_slug_id = answer.worst_slug_id
          )
    )
    SELECT (SELECT count(*) FROM projected) <> effective.answer_count
       OR (SELECT count(DISTINCT participant_index) FROM projected) <> effective.participant_count
       OR EXISTS (
           SELECT FROM ranking_input_answer answer
           WHERE answer.input_snapshot_id = effective.id AND NOT EXISTS (
               SELECT FROM projected source
               JOIN ranking_input_participant_eligibility source_participant
                 ON source_participant.input_snapshot_id = baseline.id
                AND source_participant.participant_index = source.participant_index
               JOIN ranking_input_participant_eligibility participant
                 ON participant.input_snapshot_id = effective.id
                AND participant.participant_index = answer.participant_index
                AND participant.user_id = source_participant.user_id
               WHERE source.position = answer.position
                 AND (source.best_slug_id, source.worst_slug_id,
                      source.candidate_set, source.effective_candidate_set)
                     IS NOT DISTINCT FROM
                     (answer.best_slug_id, answer.worst_slug_id,
                      answer.candidate_set, answer.effective_candidate_set)
           )
       ) INTO mismatch;
    IF mismatch THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'comparison_baseline_projection_mismatch';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER comparison_input_baseline_binding
BEFORE INSERT ON comparison_input_baseline
FOR EACH ROW EXECUTE FUNCTION enforce_comparison_input_baseline();
CREATE TRIGGER comparison_input_baseline_immutable
BEFORE UPDATE ON comparison_input_baseline
FOR EACH ROW EXECUTE FUNCTION reject_ranking_input_update();

CREATE TRIGGER comparison_input_baseline_retained
BEFORE DELETE ON comparison_input_baseline
FOR EACH ROW EXECUTE FUNCTION protect_retained_ranking_input_delete();
--> statement-breakpoint
CREATE FUNCTION require_initial_analysis_input_correspondence(
    effective analysis_input_snapshot, baseline analysis_input_snapshot, participant_indices integer[]
) RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF effective.data_generation <> baseline.data_generation THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_baseline_scope',
            MESSAGE = 'initial analysis evidence requires a same-generation baseline';
    END IF;
    IF (SELECT count(*) FROM analysis_input_participant_eligibility
        WHERE input_snapshot_id = baseline.id AND user_id IS NOT NULL) <> baseline.participant_count
       OR (SELECT count(*) FROM analysis_input_participant_eligibility
            WHERE input_snapshot_id = effective.id AND user_id IS NOT NULL) <> effective.participant_count
       OR EXISTS (
            SELECT FROM unnest(participant_indices) WITH ORDINALITY mapping(source_index, position)
            LEFT JOIN analysis_input_participant_eligibility source
                ON source.input_snapshot_id = baseline.id AND source.participant_index = mapping.source_index
            LEFT JOIN analysis_input_participant_eligibility target
                ON target.input_snapshot_id = effective.id AND target.participant_index = mapping.position - 1
            WHERE source.user_id IS NULL OR target.user_id IS NULL
               OR source.user_id IS DISTINCT FROM target.user_id
        ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_baseline_private_sources',
            MESSAGE = 'analysis baseline requires original participant correspondence';
    END IF;
END;
$$;

CREATE FUNCTION require_analysis_input_provenance(
    effective analysis_input_snapshot, baseline analysis_input_snapshot, participant_indices integer[]
) RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM require_initial_analysis_input_correspondence(effective, baseline, participant_indices);
END;
$$;

CREATE OR REPLACE FUNCTION enforce_analysis_input_baseline()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    effective analysis_input_snapshot%ROWTYPE;
    baseline analysis_input_snapshot%ROWTYPE;
    baseline_certificate analysis_input_baseline%ROWTYPE;
BEGIN
    PERFORM id FROM analysis_input_snapshot
    WHERE id IN (NEW.input_snapshot_id, NEW.baseline_input_snapshot_id)
    ORDER BY id FOR NO KEY UPDATE;
    SELECT * INTO effective FROM analysis_input_snapshot WHERE id = NEW.input_snapshot_id;
    SELECT * INTO baseline FROM analysis_input_snapshot WHERE id = NEW.baseline_input_snapshot_id;
    IF effective.id IS NULL OR baseline.id IS NULL
       OR effective.conversation_id <> NEW.conversation_id
       OR baseline.conversation_id <> NEW.conversation_id
       OR effective.payload_version <> 2 OR baseline.payload_version <> 2
       OR NOT EXISTS (
           SELECT FROM conversation WHERE id = NEW.conversation_id AND conversation_type = 'polis'
       ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_baseline_scope',
            MESSAGE = 'analysis baseline scope/provenance mismatch';
    END IF;
    IF NEW.source_vote_count < baseline.vote_count
       OR NEW.source_participant_count < baseline.participant_count
       OR NEW.source_participant_count > NEW.source_vote_count THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_baseline_source_counts',
            MESSAGE = 'analysis source totals must cover the eligible numerical population';
    END IF;
    IF cardinality(NEW.participant_indices) <> effective.participant_count
       OR cardinality(NEW.opinion_indices) <> effective.opinion_count
       OR EXISTS (
           SELECT FROM unnest(NEW.participant_indices) value
           WHERE value IS NULL OR value < 0 OR value >= baseline.participant_count
       )
       OR EXISTS (
           SELECT FROM unnest(NEW.opinion_indices) value
           WHERE value IS NULL OR value < 0 OR value >= baseline.opinion_count
       )
       OR (SELECT count(DISTINCT value) FROM unnest(NEW.participant_indices) value)
           <> effective.participant_count
       OR (SELECT count(DISTINCT value) FROM unnest(NEW.opinion_indices) value)
           <> effective.opinion_count
       OR effective.vote_count > baseline.vote_count THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_baseline_projection',
            MESSAGE = 'analysis baseline local index projection mismatch';
    END IF;
    IF effective.id = baseline.id THEN
        IF NEW.participant_indices IS DISTINCT FROM ARRAY(
               SELECT generate_series(0, baseline.participant_count - 1)
           ) OR NEW.opinion_indices IS DISTINCT FROM ARRAY(
               SELECT generate_series(0, baseline.opinion_count - 1)
           ) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_baseline_projection',
                MESSAGE = 'complete analysis baseline must use identity projection';
        END IF;
    ELSE
        SELECT * INTO baseline_certificate FROM analysis_input_baseline
        WHERE input_snapshot_id = baseline.id AND baseline_input_snapshot_id = baseline.id;
        IF baseline_certificate.input_snapshot_id IS NULL THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_baseline_direct',
                MESSAGE = 'analysis baseline must reference certified complete evidence directly';
        END IF;
        IF NEW.source_vote_count <> baseline_certificate.source_vote_count
           OR NEW.source_participant_count <> baseline_certificate.source_participant_count THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_baseline_source_counts',
                MESSAGE = 'analysis projection must retain its certified source totals';
        END IF;
    END IF;
    -- PostgreSQL cannot decode zstd: the writer parses the V2 catalogue/hash and
    -- verifies every numerical cell before inserting this certificate.
    PERFORM require_analysis_input_provenance(effective, baseline, NEW.participant_indices);
    RETURN NEW;
END;
$$;

CREATE TRIGGER analysis_input_baseline_binding
BEFORE INSERT ON analysis_input_baseline
FOR EACH ROW EXECUTE FUNCTION enforce_analysis_input_baseline();

CREATE OR REPLACE FUNCTION protect_analysis_input_baseline()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_input_immutable',
            MESSAGE = 'certified analysis evidence is immutable';
    END IF;
    PERFORM id FROM analysis_input_snapshot
    WHERE id IN (OLD.input_snapshot_id, OLD.baseline_input_snapshot_id)
    ORDER BY id FOR NO KEY UPDATE;
    IF EXISTS (
        SELECT FROM analysis_snapshot publication
        JOIN analysis_input_baseline certificate
            ON certificate.input_snapshot_id = publication.input_snapshot_id
        WHERE certificate.input_snapshot_id = OLD.input_snapshot_id
           OR certificate.baseline_input_snapshot_id = OLD.input_snapshot_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_input_retained',
            MESSAGE = 'published analysis retains its complete numerical evidence';
    END IF;
    RETURN OLD;
END;
$$;

CREATE TRIGGER analysis_input_baseline_immutable_retained
BEFORE UPDATE OR DELETE ON analysis_input_baseline
FOR EACH ROW EXECUTE FUNCTION protect_analysis_input_baseline();

CREATE OR REPLACE FUNCTION protect_certified_analysis_input()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.export_votes_revoked_at IS NULL AND NEW.export_votes_revoked_at IS NOT NULL
            AND to_jsonb(OLD) - 'export_votes_revoked_at' = to_jsonb(NEW) - 'export_votes_revoked_at' THEN
            RETURN NEW;
        END IF;
    END IF;
    IF EXISTS (SELECT FROM analysis_input_baseline
        WHERE input_snapshot_id = OLD.id OR baseline_input_snapshot_id = OLD.id)
      OR EXISTS (SELECT FROM analysis_snapshot WHERE input_snapshot_id = OLD.id) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_input_immutable',
            MESSAGE = 'certified or published analysis evidence cannot be changed';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER analysis_input_snapshot_immutable_retained
BEFORE UPDATE OR DELETE ON analysis_input_snapshot
FOR EACH ROW EXECUTE FUNCTION protect_certified_analysis_input();

CREATE OR REPLACE FUNCTION bind_analysis_publication_evidence()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    evidence analysis_input_snapshot%ROWTYPE;
    complete_id integer;
BEGIN
    IF TG_OP = 'UPDATE'
       AND (NEW.input_snapshot_id, NEW.conversation_id, NEW.data_generation)
           IS DISTINCT FROM (OLD.input_snapshot_id, OLD.conversation_id, OLD.data_generation) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_input_immutable',
            MESSAGE = 'published analysis evidence cannot be rebound';
    END IF;
    SELECT baseline_input_snapshot_id INTO complete_id
    FROM analysis_input_baseline WHERE input_snapshot_id = NEW.input_snapshot_id;
    -- Share the certificate-deletion lock boundary. Recheck certification after
    -- locking so a concurrent retirement cannot strand a newly published result.
    PERFORM id FROM analysis_input_snapshot
    WHERE id IN (NEW.input_snapshot_id, complete_id)
    ORDER BY id FOR NO KEY UPDATE;
    SELECT * INTO evidence FROM analysis_input_snapshot WHERE id = NEW.input_snapshot_id;
    IF evidence.payload_version = 2 AND (
        evidence.conversation_id <> NEW.conversation_id
        OR evidence.data_generation <> NEW.data_generation
        OR NOT EXISTS (
            SELECT FROM analysis_input_baseline target
            JOIN analysis_input_baseline baseline
                ON baseline.input_snapshot_id = target.baseline_input_snapshot_id
               AND baseline.baseline_input_snapshot_id = baseline.input_snapshot_id
            WHERE target.input_snapshot_id = NEW.input_snapshot_id
              AND target.conversation_id = NEW.conversation_id
        )
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_publication_evidence',
            MESSAGE = 'new analysis publication requires certified complete numerical evidence';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER analysis_snapshot_retained_input_binding
BEFORE INSERT OR UPDATE OF input_snapshot_id, conversation_id, data_generation ON analysis_snapshot
FOR EACH ROW EXECUTE FUNCTION bind_analysis_publication_evidence();

-- Initial close and checkpoint binding.

CREATE FUNCTION protect_conversation_analysis_close()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    parent conversation%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_close_immutable',
            MESSAGE = 'historical analysis closes remain retention roots';
    END IF;
    IF TG_OP = 'UPDATE'
       AND (NEW.id, NEW.conversation_id, NEW.close_epoch, NEW.source_revision, NEW.finalized_at)
           IS DISTINCT FROM
           (OLD.id, OLD.conversation_id, OLD.close_epoch, OLD.source_revision, OLD.finalized_at) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_close_immutable',
            MESSAGE = 'analysis close provenance cannot be rebound';
    END IF;
    -- Application callers take this parent lock before modifying a close row.
    SELECT * INTO parent FROM conversation WHERE id = NEW.conversation_id FOR NO KEY UPDATE;
    IF parent.id IS NULL OR parent.current_content_id IS NULL OR parent.deleted_at IS NOT NULL
       OR parent.is_importing OR NOT parent.is_closed OR NOT parent.vote_buffer_drained
       OR parent.closed_finalized_at IS NULL
       OR parent.vote_buffer_epoch <> NEW.close_epoch
       OR parent.closing_target_revision IS DISTINCT FROM NEW.source_revision
       OR parent.closed_finalized_at IS DISTINCT FROM NEW.finalized_at THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_close_current',
            MESSAGE = 'only the current finalized close can change analysis selection';
    END IF;
    IF TG_OP = 'INSERT' AND NEW.selected_input_mode <> 'closing' THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_close_initial_mode',
            MESSAGE = 'each finalized close starts with closing inputs';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER conversation_analysis_close_provenance
BEFORE INSERT OR UPDATE OR DELETE ON conversation_analysis_close
FOR EACH ROW EXECUTE FUNCTION protect_conversation_analysis_close();

CREATE FUNCTION bind_initial_polis_analysis_close()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    source conversation_analysis_close%ROWTYPE;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_analysis_close_immutable',
            MESSAGE = 'initial closing result references cannot be changed';
    END IF;
    PERFORM id FROM conversation WHERE id = NEW.conversation_id FOR NO KEY UPDATE;
    SELECT * INTO source FROM conversation_analysis_close WHERE id = NEW.close_id;
    IF NOT EXISTS (
        SELECT FROM conversation parent
        WHERE parent.id = NEW.conversation_id AND parent.current_content_id IS NOT NULL
          AND parent.deleted_at IS NULL AND NOT parent.is_importing
          AND parent.is_closed AND parent.vote_buffer_drained
          AND parent.closed_finalized_at = source.finalized_at
          AND parent.vote_buffer_epoch = source.close_epoch
          AND parent.closing_target_revision = source.source_revision
          AND parent.conversation_type = 'polis'
    ) OR source.conversation_id IS DISTINCT FROM NEW.conversation_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_analysis_close_initial_source',
            MESSAGE = 'initial result references must belong to the current Polis close';
    END IF;
    -- Serialize sealing with source updates; recheck the entire native scope
    -- after waiting, not just the view's ID.
    PERFORM id FROM conversation_view_snapshot
    WHERE id = NEW.original_view_snapshot_id FOR NO KEY UPDATE;
    IF NOT EXISTS (
        SELECT FROM conversation_view_snapshot view
        JOIN analysis_snapshot snapshot ON snapshot.id = view.analysis_snapshot_id
        JOIN analysis_snapshot_result result ON result.analysis_snapshot_id = snapshot.id
          AND result.conversation_id = view.conversation_id
          AND result.opinion_group_spec_id = view.opinion_group_spec_id
        JOIN conversation_view_snapshot_checkpoint_reason checkpoint
          ON checkpoint.conversation_view_snapshot_id = view.id
          AND checkpoint.conversation_id = view.conversation_id
          AND checkpoint.opinion_group_spec_id = view.opinion_group_spec_id
          AND checkpoint.reason = 'conversation_closed'
        WHERE view.id = NEW.original_view_snapshot_id
          AND view.conversation_id = NEW.conversation_id
          AND view.opinion_group_spec_id = NEW.opinion_group_spec_id
          AND view.is_closed AND view.activated_at IS NOT NULL
          AND snapshot.conversation_id = NEW.conversation_id
          AND snapshot.data_generation = source.source_revision
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_analysis_close_checkpoint',
            MESSAGE = 'closing evidence requires an activated native closing checkpoint';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER polis_analysis_close_initial_binding
BEFORE INSERT OR UPDATE OR DELETE ON polis_analysis_close
FOR EACH ROW EXECUTE FUNCTION bind_initial_polis_analysis_close();

CREATE FUNCTION protect_polis_closing_view()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (
        SELECT FROM polis_analysis_close
        WHERE original_view_snapshot_id = OLD.id
    ) THEN
        IF TG_OP = 'DELETE' THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_closing_view_immutable',
                MESSAGE = 'accepted closing views remain retention roots';
        END IF;
        -- Content erasure may clear its reference, but cannot replace provenance.
        IF (to_jsonb(NEW) - 'conversation_content_id')
            IS DISTINCT FROM (to_jsonb(OLD) - 'conversation_content_id')
           OR (NEW.conversation_content_id IS DISTINCT FROM OLD.conversation_content_id
               AND NEW.conversation_content_id IS NOT NULL) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_closing_view_immutable',
                MESSAGE = 'accepted closing views cannot change numerical or survey provenance';
        END IF;
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER conversation_view_snapshot_closing_retention
BEFORE UPDATE OR DELETE ON conversation_view_snapshot
FOR EACH ROW EXECUTE FUNCTION protect_polis_closing_view();

CREATE FUNCTION protect_polis_closing_checkpoint()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF OLD.reason = 'conversation_closed' AND EXISTS (
        SELECT FROM polis_analysis_close WHERE original_view_snapshot_id = OLD.conversation_view_snapshot_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_closing_checkpoint_immutable',
            MESSAGE = 'the original closing checkpoint remains historical evidence';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER conversation_view_snapshot_closing_checkpoint_retention
BEFORE UPDATE OR DELETE ON conversation_view_snapshot_checkpoint_reason
FOR EACH ROW EXECUTE FUNCTION protect_polis_closing_checkpoint();

-- Replacement generation binding.

CREATE FUNCTION protect_polis_analysis_close_generation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND
        (NEW.conversation_id, NEW.data_generation, NEW.close_id)
        IS DISTINCT FROM (OLD.conversation_id, OLD.data_generation, OLD.close_id)) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_close_generation_immutable',
            MESSAGE = 'a scheduled generation cannot change its close';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        -- The generation publication trigger checks the pinned inputs.
        RETURN NEW;
    END IF;
    IF NEW.input_snapshot_id IS NOT NULL OR NEW.published_at IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_close_generation_initial',
            MESSAGE = 'schedule before capturing and publishing the generation';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER polis_analysis_close_generation_provenance
BEFORE INSERT OR UPDATE OR DELETE ON polis_analysis_close_generation
FOR EACH ROW EXECUTE FUNCTION protect_polis_analysis_close_generation();

-- Derived closing evidence.

CREATE OR REPLACE FUNCTION require_analysis_input_provenance(
    effective analysis_input_snapshot, baseline analysis_input_snapshot, participant_indices integer[]
) RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    closing_generation boolean;
BEGIN
    SELECT EXISTS (
        SELECT FROM polis_analysis_close_generation work
        WHERE work.conversation_id = effective.conversation_id
          AND work.data_generation = effective.data_generation
    ) INTO closing_generation;
    IF NOT closing_generation THEN
        PERFORM require_initial_analysis_input_correspondence(effective, baseline, participant_indices);
        RETURN;
    END IF;

    IF effective.data_generation <= baseline.data_generation OR NOT EXISTS (
        SELECT FROM polis_analysis_close_generation work
        JOIN conversation_analysis_close source ON source.id = work.close_id
        JOIN polis_analysis_close native ON native.close_id = source.id
        JOIN conversation_view_snapshot view ON view.id = native.original_view_snapshot_id
        JOIN analysis_snapshot result ON result.id = view.analysis_snapshot_id
        JOIN analysis_input_baseline cert ON cert.input_snapshot_id = result.input_snapshot_id
        WHERE work.conversation_id = effective.conversation_id
          AND work.data_generation = effective.data_generation
          AND source.source_revision = baseline.data_generation
          AND cert.baseline_input_snapshot_id = baseline.id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_closing_baseline_source',
            MESSAGE = 'derived analysis input must use complete evidence from its bound original close';
    END IF;
    IF EXISTS (
        SELECT FROM analysis_input_participant_eligibility WHERE input_snapshot_id = effective.id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_closing_input_identity_free',
            MESSAGE = 'derived closing inputs cannot have account links';
    END IF;
END;
$$;

-- Check private-link writes in batches. The scheduling transaction creates the
-- immutable generation binding before any worker can write that generation.
CREATE FUNCTION reject_closing_analysis_private_links()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (
        SELECT FROM (SELECT DISTINCT input_snapshot_id FROM new_links) links
        JOIN analysis_input_snapshot input ON input.id = links.input_snapshot_id
        JOIN polis_analysis_close_generation work ON work.conversation_id = input.conversation_id
           AND work.data_generation = input.data_generation
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'analysis_closing_input_identity_free',
            MESSAGE = 'derived closing inputs cannot have account links';
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER analysis_closing_input_no_private_links_insert
AFTER INSERT ON analysis_input_participant_eligibility
REFERENCING NEW TABLE AS new_links
FOR EACH STATEMENT EXECUTE FUNCTION reject_closing_analysis_private_links();

CREATE TRIGGER analysis_closing_input_no_private_links_update
AFTER UPDATE ON analysis_input_participant_eligibility
REFERENCING NEW TABLE AS new_links
FOR EACH STATEMENT EXECUTE FUNCTION reject_closing_analysis_private_links();

-- Generation publication fencing.

CREATE FUNCTION guard_polis_close_generation_publication()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF OLD.published_at IS NOT NULL
       OR (OLD.input_snapshot_id IS NOT NULL AND NEW.input_snapshot_id IS DISTINCT FROM OLD.input_snapshot_id)
       OR NEW.input_snapshot_id IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_close_publication_immutable',
            MESSAGE = 'accepted publications and pinned inputs cannot be changed';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER polis_close_generation_publication_guard
BEFORE UPDATE ON polis_analysis_close_generation
FOR EACH ROW EXECUTE FUNCTION guard_polis_close_generation_publication();

CREATE FUNCTION guard_polis_close_replacement_view()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    binding polis_analysis_close_generation%ROWTYPE;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        IF OLD.close_replacement_generation IS NOT NULL AND (
            TG_OP = 'DELETE'
            OR (to_jsonb(NEW) - 'conversation_content_id') IS DISTINCT FROM
               (to_jsonb(OLD) - 'conversation_content_id')
            OR (NEW.conversation_content_id IS DISTINCT FROM OLD.conversation_content_id
                AND NEW.conversation_content_id IS NOT NULL)
        ) OR (TG_OP = 'UPDATE' AND NEW.close_replacement_generation IS DISTINCT FROM OLD.close_replacement_generation) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_close_replacement_view_immutable',
                MESSAGE = 'replacement view provenance cannot be changed';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;
    IF NEW.close_replacement_generation IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO binding FROM polis_analysis_close_generation
    WHERE conversation_id = NEW.conversation_id AND data_generation = NEW.close_replacement_generation
    FOR SHARE;
    IF binding.published_at IS NOT NULL OR NEW.activated_at IS NOT NULL OR NOT NEW.is_closed
       OR NEW.view_reason <> 'analysis_completed' OR NOT EXISTS (
        SELECT FROM polis_analysis_close native
        JOIN analysis_snapshot snapshot ON snapshot.id = NEW.analysis_snapshot_id
           AND snapshot.conversation_id = native.conversation_id
           AND snapshot.data_generation = binding.data_generation
           AND snapshot.input_snapshot_id = binding.input_snapshot_id
        JOIN analysis_snapshot_result result ON result.analysis_snapshot_id = snapshot.id
           AND result.conversation_id = native.conversation_id
           AND result.opinion_group_spec_id = native.opinion_group_spec_id
        JOIN analysis_input_baseline cert ON cert.input_snapshot_id = snapshot.input_snapshot_id
        JOIN conversation_view_snapshot original ON original.id = native.original_view_snapshot_id
        JOIN analysis_snapshot original_analysis ON original_analysis.id = original.analysis_snapshot_id
        JOIN analysis_input_baseline original_cert ON original_cert.input_snapshot_id = original_analysis.input_snapshot_id
        WHERE native.close_id = binding.close_id AND native.opinion_group_spec_id = NEW.opinion_group_spec_id
           AND cert.baseline_input_snapshot_id = original_cert.baseline_input_snapshot_id
           AND (NEW.survey_aggregate_snapshot_id IS NULL OR EXISTS (
               SELECT FROM survey_aggregate_snapshot survey
               WHERE survey.id = NEW.survey_aggregate_snapshot_id
                   AND survey.conversation_id = NEW.conversation_id
                   AND survey.analysis_snapshot_id = snapshot.id
                    AND survey.source_survey_aggregate_snapshot_id = original.survey_aggregate_snapshot_id
                    AND EXISTS (
                        SELECT FROM analysis_survey_choice_capture capture
                        WHERE capture.survey_aggregate_snapshot_id = survey.source_survey_aggregate_snapshot_id
                          AND capture.baseline_input_snapshot_id = cert.baseline_input_snapshot_id
                    )
           ))
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'polis_close_replacement_capture',
            MESSAGE = 'replacement view must use the pinned capture and a bound native spec';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER polis_close_replacement_view_guard
BEFORE INSERT OR UPDATE OR DELETE ON conversation_view_snapshot
FOR EACH ROW EXECUTE FUNCTION guard_polis_close_replacement_view();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION protect_retained_participant_eligibility() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_TABLE_NAME = 'analysis_input_participant_eligibility' THEN
        IF NOT EXISTS (
            SELECT 1 FROM analysis_input_snapshot
            WHERE id = NEW.input_snapshot_id
              AND NEW.participant_index >= 0
              AND NEW.participant_index < participant_count
        ) THEN
            RAISE EXCEPTION 'participant index is outside retained numerical input' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF TG_OP = 'INSERT' THEN
        RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'qv_input_ballot_eligibility' THEN
        IF NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
           OR NEW.ballot_index IS DISTINCT FROM OLD.ballot_index THEN
            RAISE EXCEPTION 'retained ballot identity is immutable' USING ERRCODE = '23514';
        END IF;
    ELSE
        IF NEW.input_snapshot_id IS DISTINCT FROM OLD.input_snapshot_id
           OR NEW.participant_index IS DISTINCT FROM OLD.participant_index THEN
            RAISE EXCEPTION 'retained participant identity is immutable' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'retained participant account cannot be replaced or reattached' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER protect_analysis_input_participant_eligibility
BEFORE INSERT OR UPDATE ON analysis_input_participant_eligibility
FOR EACH ROW EXECUTE FUNCTION protect_retained_participant_eligibility();
CREATE TRIGGER protect_ranking_input_participant_eligibility
BEFORE UPDATE ON ranking_input_participant_eligibility
FOR EACH ROW EXECUTE FUNCTION protect_retained_participant_eligibility();
CREATE TRIGGER protect_qv_input_ballot_eligibility
BEFORE UPDATE ON qv_input_ballot_eligibility
FOR EACH ROW EXECUTE FUNCTION protect_retained_participant_eligibility();
