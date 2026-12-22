SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF EXISTS (
        SELECT FROM conversation_export_object o
        JOIN conversation_export_artifact a ON a.id = o.artifact_id
        JOIN conversation_export_generation g ON g.id = a.generation_id
        JOIN conversation c ON c.id = g.conversation_id
        WHERE a.audience = 'owner' AND o.object_deleted_at IS NULL
          AND (EXISTS (SELECT FROM project_survey_revision r WHERE r.project_id = c.project_id)
            OR EXISTS (
                SELECT FROM survey_choice_capture cap
                JOIN survey_choice_capture_source s ON s.capture_id = cap.id
                WHERE cap.conversation_id = c.id AND s.project_id IS NOT NULL
            ))
    ) THEN
        RAISE EXCEPTION 'Verify expiry and cleanup of owner exports for legacy project surveys before retirement';
    END IF;
END;
$$;

LOCK TABLE gathering_config, conversation_draft, gathering_response, gathering_response_content
    IN SHARE ROW EXCLUSIVE MODE;

UPDATE gathering_config
SET allow_new_responses = true
WHERE NOT allow_new_responses AND (
    gathering_mode = 'new'
    OR (gathering_mode = 'amend' AND id IN (
        SELECT config_id
        FROM gathering_response
        WHERE deleted_at IS NULL
          AND account_hidden_at IS NULL
          AND current_content_id IS NOT NULL
        GROUP BY config_id
        HAVING bool_and(is_seed)
    ))
);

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

DELETE FROM content_translation_work WHERE source_kind = 'project_survey_question';

UPDATE survey_export_answer e
SET write_in_version = NULL
FROM project_survey_answer a
WHERE e.response_id IS NULL AND e.write_in_version = a.write_in_version;

ALTER TABLE "content_translation_work" DROP CONSTRAINT "content_translation_work_source_check";
ALTER TABLE "content_translation_work" DROP CONSTRAINT "content_translation_work_gathering_source_check";
DROP INDEX "content_translation_work_conversation_unique";
DROP INDEX "content_translation_work_opinion_unique";
DROP INDEX "content_translation_work_survey_question_unique";
DROP INDEX "content_translation_work_project_unique";
DROP INDEX "content_translation_work_ranking_item_unique";
DROP INDEX "content_translation_work_gathering_field_unique";
DROP INDEX "content_translation_work_gathering_response_unique";
ALTER TABLE "survey_choice_capture_source" DROP CONSTRAINT "capture_source_project_revision_fk";
ALTER TABLE "prioritization_ranking_source" DROP CONSTRAINT "prioritization_ranking_source_X4DehIw42iH3_fkey";
ALTER TABLE "project_survey_answer" DROP CONSTRAINT "project_survey_answer_FLli4X2iw1hA_fkey";
ALTER TABLE "content_translation_work" DROP CONSTRAINT "translation_work_project_survey_revision_fk";
ALTER TABLE "content_translation_work" DROP CONSTRAINT "translation_work_project_survey_question_fk";
ALTER TABLE "project_survey_question_translation" DROP CONSTRAINT "project_survey_translation_revision_fk";
ALTER TABLE "project_survey_question_translation" DROP CONSTRAINT "project_survey_translation_question_fk";
DROP TABLE "project_survey_answer";
DROP TABLE "project_survey_question_identity";
DROP TABLE "project_survey_revision";
DROP TABLE "project_survey_question_translation";
ALTER TABLE "gathering_response" DROP CONSTRAINT "gathering_response_seed_author_check";
ALTER TABLE "content_translation_work" DROP CONSTRAINT "content_translation_work_project_survey_check";
DROP INDEX "content_translation_work_project_survey_unique";
ALTER TABLE "content_translation_work" DROP COLUMN "project_id";
ALTER TABLE "content_translation_work" DROP COLUMN "project_survey_revision";
ALTER TABLE "content_translation_work" DROP COLUMN "project_survey_question_id";
DROP INDEX "gathering_response_author_unique";
CREATE UNIQUE INDEX "gathering_response_author_unique" ON "gathering_response" ("conversation_id","author_id") WHERE ("deleted_at" is null);
ALTER TABLE "gathering_config" ADD CONSTRAINT "gathering_new_responses_check" CHECK ((("gathering_mode" = 'amend') or ("allow_new_responses" = true)));
ALTER TABLE "gathering_response" DROP CONSTRAINT "gathering_response_author_check", ADD CONSTRAINT "gathering_response_author_check" CHECK (((("author_id" is not null)) or (("account_hidden_at" is not null))));
ALTER TABLE "gathering_response" DROP COLUMN "is_seed";
ALTER TYPE "content_translation_source_kind" RENAME TO "retired_translation_source_kind";
CREATE TYPE "content_translation_source_kind" AS ENUM('conversation', 'opinion', 'survey_question', 'project', 'ranking_item', 'gathering_field', 'gathering_response');
ALTER TABLE "content_translation_work" ALTER COLUMN "source_kind" SET DATA TYPE "content_translation_source_kind" USING "source_kind"::text::"content_translation_source_kind";
DROP TYPE "retired_translation_source_kind";
CREATE UNIQUE INDEX "content_translation_work_conversation_unique" ON "content_translation_work" ("conversation_content_id","display_language_code") WHERE (("source_kind" = 'conversation') and (("conversation_content_id" is not null)));
CREATE UNIQUE INDEX "content_translation_work_project_unique" ON "content_translation_work" ("project_content_id","display_language_code") WHERE (("source_kind" = 'project') and (("project_content_id" is not null)));
CREATE UNIQUE INDEX "content_translation_work_opinion_unique" ON "content_translation_work" ("opinion_content_id","display_language_code") WHERE (("source_kind" = 'opinion') and (("opinion_content_id" is not null)));
CREATE UNIQUE INDEX "content_translation_work_survey_question_unique" ON "content_translation_work" ("survey_question_content_id","survey_question_option_content_ids","display_language_code") WHERE (("source_kind" = 'survey_question') and (("survey_question_content_id" is not null)) and (("survey_question_option_content_ids" is not null)));
CREATE UNIQUE INDEX "content_translation_work_ranking_item_unique" ON "content_translation_work" ("ranking_item_content_id","display_language_code") WHERE (("source_kind" = 'ranking_item') and (("ranking_item_content_id" is not null)));
CREATE UNIQUE INDEX "content_translation_work_gathering_field_unique" ON "content_translation_work" ("gathering_field_id","display_language_code") WHERE "source_kind" = 'gathering_field';
CREATE UNIQUE INDEX "content_translation_work_gathering_response_unique" ON "content_translation_work" ("gathering_response_content_id","display_language_code") WHERE "source_kind" = 'gathering_response';
ALTER TABLE "content_translation_work" ADD CONSTRAINT "content_translation_work_gathering_source_check" CHECK ((((("source_kind" = 'gathering_field') and (("gathering_field_id" is not null)) and (("gathering_response_content_id" is null)))) or ((("source_kind" = 'gathering_response') and (("gathering_field_id" is null)) and (("gathering_response_content_id" is not null)))) or ((("source_kind" not in ('gathering_field', 'gathering_response')) and (("gathering_field_id" is null)) and (("gathering_response_content_id" is null))))));
ALTER TABLE "content_translation_work" ADD CONSTRAINT "content_translation_work_source_check" CHECK ((((("source_kind" = 'conversation') and (("conversation_id" is not null)) and (("project_content_id" is null)) and (("conversation_content_id" is not null)) and (("opinion_content_id" is null)) and (("survey_question_content_id" is null)) and (("survey_question_option_content_ids" is null)) and (("ranking_item_content_id" is null)))) or ((("source_kind" = 'project') and (("conversation_id" is null)) and (("project_content_id" is not null)) and (("conversation_content_id" is null)) and (("opinion_content_id" is null)) and (("survey_question_content_id" is null)) and (("survey_question_option_content_ids" is null)) and (("ranking_item_content_id" is null)))) or ((("source_kind" = 'opinion') and (("conversation_id" is not null)) and (("project_content_id" is null)) and (("conversation_content_id" is null)) and (("opinion_content_id" is not null)) and (("survey_question_content_id" is null)) and (("survey_question_option_content_ids" is null)) and (("ranking_item_content_id" is null)))) or ((("source_kind" = 'survey_question') and (("project_content_id" is null)) and (("conversation_content_id" is null)) and (("opinion_content_id" is null)) and (("survey_question_content_id" is not null)) and (("survey_question_option_content_ids" is not null)) and (("ranking_item_content_id" is null)))) or ((("source_kind" = 'ranking_item') and (("conversation_id" is not null)) and (("project_content_id" is null)) and (("conversation_content_id" is null)) and (("opinion_content_id" is null)) and (("survey_question_content_id" is null)) and (("survey_question_option_content_ids" is null)) and (("ranking_item_content_id" is not null)))) or ((("source_kind" in ('gathering_field', 'gathering_response')) and (("conversation_id" is not null)) and (("project_content_id" is null)) and (("conversation_content_id" is null)) and (("opinion_content_id" is null)) and (("survey_question_content_id" is null)) and (("survey_question_option_content_ids" is null)) and (("ranking_item_content_id" is null))))));
