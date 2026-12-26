DROP FUNCTION public.prune_one_export_conversation();

CREATE FUNCTION public.prepare_export_reference_cleanup() RETURNS bigint[]
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
    cid integer;
    kept_inputs integer[];
    kept_surveys integer[];
    newest_analysis integer;
    newest_generation integer;
    removed boolean;
    vote_source_ids bigint[];
    answer_rows integer;
    batch_limit CONSTANT integer := 1000;
BEGIN
    IF NOT has_table_privilege('public.analysis_export_vote_source', 'DELETE') THEN
        RAISE insufficient_privilege;
    END IF;
    SELECT conversation_id INTO cid FROM conversation_export_disclosure
      WHERE prune_after <= now() ORDER BY prune_after, conversation_id
      LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF cid IS NULL THEN RETURN NULL; END IF;
    SELECT current_content_id IS NULL OR deleted_at IS NOT NULL INTO removed FROM conversation WHERE id = cid;
    SELECT max(a.id), max(a.data_generation) INTO newest_analysis, newest_generation
    FROM analysis_snapshot a WHERE a.conversation_id = cid;
    WITH latest AS (
        SELECT id FROM conversation_view_snapshot
        WHERE conversation_id = cid AND activated_at IS NOT NULL AND analysis_snapshot_id IS NOT NULL
          AND close_replacement_generation IS NULL
        ORDER BY created_at DESC, id DESC LIMIT 1
    ), current_close AS (
        SELECT x.* FROM conversation_analysis_close x JOIN conversation c ON c.id = x.conversation_id
        WHERE c.id = cid AND c.is_closed AND c.vote_buffer_epoch = x.close_epoch
          AND c.closed_finalized_at = x.finalized_at AND c.closing_target_revision = x.source_revision
    ), closing AS (
        SELECT b.original_view_snapshot_id AS id
        FROM current_close x JOIN polis_analysis_close b ON b.close_id = x.id
        UNION ALL
        SELECT v.id FROM current_close x
        JOIN polis_analysis_close_generation g ON g.close_id = x.id AND g.published_at IS NOT NULL
          AND g.data_generation IN (
              x.served_result_revision,
              (SELECT max(latest.data_generation) FROM polis_analysis_close_generation latest
               WHERE latest.close_id = x.id AND latest.published_at IS NOT NULL)
          )
        JOIN conversation_view_snapshot v ON v.conversation_id = x.conversation_id
          AND v.close_replacement_generation = g.data_generation
    ), kept_views AS (
        SELECT id FROM latest UNION ALL SELECT id FROM closing
        UNION ALL SELECT g.view_snapshot_id FROM conversation_export_generation g
          JOIN conversation_export_request r ON r.generation_id = g.id
          WHERE g.conversation_id = cid AND g.status IN ('queued','processing')
            AND r.deleted_at IS NULL AND r.expires_at > now() AND r.status = 'processing'
        UNION ALL SELECT id FROM conversation_view_snapshot
          WHERE conversation_id = cid AND activated_at IS NULL AND
            (analysis_snapshot_id >= newest_analysis OR analysis_snapshot_id IN (
                SELECT persisted_analysis_snapshot_id FROM analysis_work_state WHERE conversation_id = cid
            ))
    )
    SELECT coalesce(array_agg(DISTINCT a.input_snapshot_id), '{}'),
           coalesce(array_agg(DISTINCT coalesce(s.source_survey_aggregate_snapshot_id, s.id))
             FILTER (WHERE s.id IS NOT NULL), '{}')
      INTO kept_inputs, kept_surveys
    FROM kept_views k JOIN conversation_view_snapshot v ON v.id = k.id
    JOIN analysis_snapshot a ON a.id = v.analysis_snapshot_id
    LEFT JOIN polis_analysis_close_generation g ON g.conversation_id = v.conversation_id
      AND g.data_generation = v.close_replacement_generation AND g.published_at IS NOT NULL
    LEFT JOIN polis_analysis_close b ON b.close_id = g.close_id
      AND b.opinion_group_spec_id = v.opinion_group_spec_id
    LEFT JOIN conversation_view_snapshot original ON original.id = b.original_view_snapshot_id
    LEFT JOIN survey_aggregate_snapshot s
      ON s.id = coalesce(v.survey_aggregate_snapshot_id, original.survey_aggregate_snapshot_id)
    WHERE NOT removed AND v.export_revoked_at IS NULL;

    SELECT kept_inputs || coalesce(array_agg(DISTINCT baseline_input_snapshot_id), '{}')
    INTO kept_inputs FROM analysis_input_baseline WHERE input_snapshot_id = ANY(kept_inputs);

    UPDATE analysis_snapshot SET export_inputs_captured = false
    WHERE conversation_id = cid AND export_inputs_captured AND input_snapshot_id <> ALL(kept_inputs)
      AND (removed OR id <= newest_analysis);
    vote_source_ids := ARRAY(
        SELECT e.id FROM analysis_input_snapshot i JOIN analysis_export_vote_source e ON e.input_snapshot_id = i.id
        WHERE i.conversation_id = cid AND i.id <> ALL(kept_inputs)
          AND (removed OR i.data_generation < newest_generation OR EXISTS (
              SELECT 1 FROM analysis_snapshot a WHERE a.input_snapshot_id = i.id AND a.id <= newest_analysis
          ))
        LIMIT batch_limit
        FOR UPDATE OF e
    );
    UPDATE survey_aggregate_snapshot SET export_answers_captured = false
    WHERE conversation_id = cid AND export_answers_captured AND id <> ALL(kept_surveys)
      AND (removed OR analysis_snapshot_id <= newest_analysis);
    UPDATE survey_export_answer SET answer_id = NULL, response_id = NULL, option_selection_id = NULL WHERE id IN (
        SELECT e.id FROM survey_aggregate_snapshot s JOIN survey_export_answer e ON e.snapshot_id = s.id
        WHERE s.conversation_id = cid AND NOT s.export_answers_captured AND e.response_id IS NOT NULL
          AND s.id <> ALL(kept_surveys)
        LIMIT batch_limit
    );
    GET DIAGNOSTICS answer_rows = ROW_COUNT;

    UPDATE conversation_export_disclosure SET prune_after =
        CASE WHEN cardinality(vote_source_ids) = batch_limit OR answer_rows = batch_limit THEN clock_timestamp() END
    WHERE conversation_id = cid;
    RETURN vote_source_ids;
END;
$$;
