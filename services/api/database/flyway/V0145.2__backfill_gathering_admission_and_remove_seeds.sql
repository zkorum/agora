SET LOCAL lock_timeout = '5s';
LOCK TABLE gathering_config, conversation_draft, gathering_response, gathering_response_content
    IN SHARE ROW EXCLUSIVE MODE;

UPDATE gathering_config
SET allow_new_responses = true
WHERE gathering_mode = 'new' AND NOT allow_new_responses;

UPDATE conversation_draft
SET content = (
        CASE WHEN content @> '{"gathering":{"gatheringMode":"new","allowNewResponses":false}}'
            THEN jsonb_set(content, '{gathering,allowNewResponses}', 'true')
            ELSE content
        END
    ) #- '{gathering,seedGatheringResponses}',
    revision = revision + 1,
    updated_at = now()
WHERE conversation_type = 'gathering' AND (
    content #> '{gathering,seedGatheringResponses}' IS NOT NULL
    OR content @> '{"gathering":{"gatheringMode":"new","allowNewResponses":false}}'
);

CREATE TEMP TABLE gathering_seed_versions ON COMMIT DROP AS
SELECT v.id
FROM gathering_response_content v
JOIN gathering_response r ON r.id = v.response_id
WHERE r.is_seed;

DELETE FROM content_translation_work
WHERE gathering_response_content_id IN (SELECT id FROM gathering_seed_versions);
DELETE FROM gathering_answer_translation
WHERE content_id IN (SELECT id FROM gathering_seed_versions);
DELETE FROM gathering_answer
WHERE content_id IN (SELECT id FROM gathering_seed_versions);
DELETE FROM gathering_moderation
WHERE response_id IN (SELECT id FROM gathering_response WHERE is_seed);

WITH removed AS (
    DELETE FROM gathering_response WHERE is_seed RETURNING id
)
DELETE FROM gathering_response_content WHERE response_id IN (SELECT id FROM removed);
