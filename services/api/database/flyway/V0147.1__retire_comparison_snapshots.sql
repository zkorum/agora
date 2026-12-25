SET LOCAL lock_timeout = '5s';

LOCK TABLE conversation, ranking_conversation_config, ranking_item,
    conversation_analysis_close, comparison_analysis_close,
    ranking_conversation_stats_snapshot, ranking_conversation_stats_checkpoint,
    ranking_conversation_stats_item, ranking_score, ranking_score_entity,
    ranking_input_snapshot, comparison_input_baseline, ranking_input_answer,
    ranking_input_item, ranking_input_participant, ranking_input_participant_eligibility,
    survey_aggregate_snapshot, survey_choice_capture
IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE retired_comparison_stats ON COMMIT DROP AS
WITH earliest AS (
    SELECT DISTINCT ON (conversation_id) id
    FROM ranking_conversation_stats_snapshot
    WHERE deleted_at IS NULL
    ORDER BY conversation_id, created_at, id
), latest_open AS (
    SELECT DISTINCT ON (s.conversation_id) s.id
    FROM ranking_conversation_stats_snapshot s
    JOIN conversation c ON c.id = s.conversation_id
    WHERE NOT c.is_closed AND s.deleted_at IS NULL AND s.derived_from_close_id IS NULL
    ORDER BY s.conversation_id, s.created_at DESC, s.id DESC
), protected_stats AS (
    SELECT id FROM earliest
    UNION ALL SELECT id FROM latest_open
    UNION ALL SELECT stats_snapshot_id FROM ranking_conversation_stats_checkpoint
    UNION ALL SELECT original_stats_snapshot_id FROM comparison_analysis_close
    UNION ALL SELECT closing_stats_snapshot_id FROM comparison_analysis_close
    UNION ALL SELECT ranking_stats_snapshot_id FROM survey_aggregate_snapshot
), pinned_scores AS (
    SELECT current_ranking_score_id AS id FROM ranking_conversation_config
    UNION ALL SELECT snapshot_ranking_score_id FROM ranking_item
    UNION ALL SELECT id FROM ranking_score WHERE user_weights_snapshot <> 'null'::jsonb
)
SELECT s.id, s.ranking_score_id
FROM ranking_conversation_stats_snapshot s
JOIN conversation c ON c.id = s.conversation_id
JOIN ranking_conversation_config config ON config.id = c.ranking_config_id
WHERE config.ranking_mode IN ('bws', 'pairwise')
  AND (NOT c.is_closed OR c.closed_finalized_at IS NOT NULL)
  AND (NOT c.is_closed OR s.derived_from_close_id IS NOT NULL
       OR s.scoring_input_revision IS DISTINCT FROM c.closing_target_revision)
  AND NOT EXISTS (SELECT FROM protected_stats p WHERE p.id = s.id)
  AND NOT EXISTS (SELECT FROM pinned_scores p WHERE p.id = s.ranking_score_id);

ALTER TABLE retired_comparison_stats ADD PRIMARY KEY (id);
ANALYZE retired_comparison_stats;

CREATE TEMP TABLE retired_comparison_inputs ON COMMIT DROP AS
WITH RECURSIVE effective AS (
    SELECT i.id
    FROM ranking_input_snapshot i
    JOIN retired_comparison_stats s ON s.id = i.stats_snapshot_id
), candidates AS (
    SELECT id FROM effective
    UNION
    SELECT root.id
    FROM effective e
    JOIN comparison_input_baseline b ON b.input_snapshot_id = e.id
    JOIN ranking_input_snapshot root ON root.id = b.baseline_input_snapshot_id
    JOIN conversation c ON c.id = root.conversation_id
    JOIN ranking_conversation_config config ON config.id = c.ranking_config_id
    WHERE root.stats_snapshot_id IS NULL
      AND root.scoring_input_revision < config.processed_scoring_input_revision
), retained AS (
    SELECT i.id
    FROM ranking_input_snapshot i
    WHERE NOT EXISTS (SELECT FROM candidates candidate WHERE candidate.id = i.id)
       OR EXISTS (SELECT FROM survey_choice_capture capture WHERE capture.ranking_input_snapshot_id = i.id)
       OR EXISTS (SELECT FROM ranking_conversation_stats_snapshot s WHERE s.reused_input_snapshot_id = i.id)
    UNION
    SELECT b.baseline_input_snapshot_id
    FROM retained r
    JOIN comparison_input_baseline b ON b.input_snapshot_id = r.id
)
SELECT candidate.id
FROM candidates candidate
WHERE NOT EXISTS (SELECT FROM retained r WHERE r.id = candidate.id);

ALTER TABLE retired_comparison_inputs ADD PRIMARY KEY (id);
ANALYZE retired_comparison_inputs;

DELETE FROM retired_comparison_stats s
USING ranking_input_snapshot i
WHERE i.stats_snapshot_id = s.id
  AND NOT EXISTS (SELECT FROM retired_comparison_inputs retired WHERE retired.id = i.id);

UPDATE ranking_conversation_stats_snapshot s
SET deleted_at = CURRENT_TIMESTAMP
FROM retired_comparison_stats retired
WHERE s.id = retired.id AND s.deleted_at IS NULL;

DELETE FROM comparison_input_baseline b
USING retired_comparison_inputs retired
WHERE b.input_snapshot_id = retired.id;

DELETE FROM ranking_input_answer a
USING retired_comparison_inputs retired
WHERE a.input_snapshot_id = retired.id;

DELETE FROM ranking_input_participant_eligibility e
USING retired_comparison_inputs retired
WHERE e.input_snapshot_id = retired.id;

DELETE FROM ranking_input_participant p
USING retired_comparison_inputs retired
WHERE p.input_snapshot_id = retired.id;

DELETE FROM ranking_input_item item
USING retired_comparison_inputs retired
WHERE item.input_snapshot_id = retired.id;

DELETE FROM ranking_input_snapshot i
USING retired_comparison_inputs retired
WHERE i.id = retired.id;

DELETE FROM ranking_conversation_stats_item item
USING retired_comparison_stats retired
WHERE item.stats_snapshot_id = retired.id;

DELETE FROM ranking_conversation_stats_snapshot s
USING retired_comparison_stats retired
WHERE s.id = retired.id;

DELETE FROM ranking_score_entity entity
USING retired_comparison_stats retired
WHERE entity.ranking_score_id = retired.ranking_score_id
  AND NOT EXISTS (
      SELECT FROM ranking_conversation_stats_snapshot s
      WHERE s.ranking_score_id = entity.ranking_score_id
  );

DELETE FROM ranking_score score
USING retired_comparison_stats retired
WHERE score.id = retired.ranking_score_id
  AND NOT EXISTS (
      SELECT FROM ranking_conversation_stats_snapshot s
      WHERE s.ranking_score_id = score.id
  );
