ALTER TABLE "survey_choice_capture_source" DROP CONSTRAINT "capture_source_project_revision_fk";--> statement-breakpoint
ALTER TABLE "prioritization_ranking_source" DROP CONSTRAINT "prioritization_ranking_source_X4DehIw42iH3_fkey";--> statement-breakpoint
ALTER TABLE "project_survey_answer" DROP CONSTRAINT "project_survey_answer_FLli4X2iw1hA_fkey";--> statement-breakpoint
ALTER TABLE "content_translation_work" DROP CONSTRAINT "translation_work_project_survey_revision_fk";--> statement-breakpoint
ALTER TABLE "content_translation_work" DROP CONSTRAINT "translation_work_project_survey_question_fk";--> statement-breakpoint
ALTER TABLE "project_survey_question_translation" DROP CONSTRAINT "project_survey_translation_revision_fk";--> statement-breakpoint
ALTER TABLE "project_survey_question_translation" DROP CONSTRAINT "project_survey_translation_question_fk";--> statement-breakpoint
DROP TABLE "project_survey_answer";--> statement-breakpoint
DROP TABLE "project_survey_question_identity";--> statement-breakpoint
DROP TABLE "project_survey_revision";--> statement-breakpoint
DROP TABLE "project_survey_question_translation";--> statement-breakpoint
ALTER TABLE "content_translation_work" DROP CONSTRAINT "content_translation_work_source_check";--> statement-breakpoint
ALTER TABLE "content_translation_work" DROP CONSTRAINT "content_translation_work_gathering_source_check";--> statement-breakpoint
ALTER TABLE "content_translation_work" DROP CONSTRAINT "content_translation_work_project_survey_check";--> statement-breakpoint
DROP INDEX "content_translation_work_conversation_unique";--> statement-breakpoint
DROP INDEX "content_translation_work_opinion_unique";--> statement-breakpoint
DROP INDEX "content_translation_work_survey_question_unique";--> statement-breakpoint
DROP INDEX "content_translation_work_project_unique";--> statement-breakpoint
DROP INDEX "content_translation_work_ranking_item_unique";--> statement-breakpoint
DROP INDEX "content_translation_work_gathering_field_unique";--> statement-breakpoint
DROP INDEX "content_translation_work_gathering_response_unique";--> statement-breakpoint
DROP INDEX "content_translation_work_project_survey_unique";--> statement-breakpoint
ALTER TABLE "survey_aggregate_option" ADD COLUMN "option_content_id" integer;--> statement-breakpoint
ALTER TABLE "survey_answer" ADD COLUMN "project_id" integer;--> statement-breakpoint
ALTER TABLE "survey_config" ADD COLUMN "project_id" integer;--> statement-breakpoint
ALTER TABLE "survey_question_option" ADD COLUMN "project_option_id" uuid;--> statement-breakpoint
ALTER TABLE "survey_question" ADD COLUMN "project_id" integer;--> statement-breakpoint
ALTER TABLE "survey_question" ADD COLUMN "project_question_id" uuid;--> statement-breakpoint
ALTER TABLE "survey_response" ADD COLUMN "project_id" integer;--> statement-breakpoint
ALTER TABLE "content_translation_work" DROP COLUMN "project_id";--> statement-breakpoint
ALTER TABLE "content_translation_work" DROP COLUMN "project_survey_revision";--> statement-breakpoint
ALTER TABLE "content_translation_work" DROP COLUMN "project_survey_question_id";--> statement-breakpoint
ALTER TABLE "survey_config" ALTER COLUMN "conversation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_response" ALTER COLUMN "conversation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_answer" ALTER COLUMN "conversation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_question" ALTER COLUMN "conversation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_config" ADD CONSTRAINT "survey_config_id_project_unique" UNIQUE("id","project_id");--> statement-breakpoint
ALTER TABLE "survey_question" ADD CONSTRAINT "survey_question_id_project_unique" UNIQUE("id","project_id");--> statement-breakpoint
ALTER TABLE "survey_question" ADD CONSTRAINT "survey_question_project_identity_key" UNIQUE("project_id","project_question_id");--> statement-breakpoint
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_project_participant_unique" UNIQUE("project_id","participant_id");--> statement-breakpoint
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_id_project_unique" UNIQUE("id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "survey_config_active_project_uidx" ON "survey_config" ("project_id") WHERE ((("project_id" is not null)) and (("deleted_at" is null)));--> statement-breakpoint
CREATE UNIQUE INDEX "survey_question_option_project_identity_uidx" ON "survey_question_option" ("survey_question_id","project_option_id") WHERE ("project_option_id" is not null);--> statement-breakpoint
ALTER TABLE "survey_aggregate_option" ADD CONSTRAINT "survey_aggregate_option_m9Wo7P7P9f6y_fkey" FOREIGN KEY ("option_content_id") REFERENCES "survey_question_option_content"("id");--> statement-breakpoint
ALTER TABLE "survey_answer" ADD CONSTRAINT "survey_answer_response_project_fk" FOREIGN KEY ("survey_response_id","project_id") REFERENCES "survey_response"("id","project_id");--> statement-breakpoint
ALTER TABLE "survey_answer" ADD CONSTRAINT "survey_answer_question_project_fk" FOREIGN KEY ("survey_question_id","project_id") REFERENCES "survey_question"("id","project_id");--> statement-breakpoint
ALTER TABLE "survey_choice_capture_source" ADD CONSTRAINT "survey_choice_capture_source_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "survey_config" ADD CONSTRAINT "survey_config_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "survey_question" ADD CONSTRAINT "survey_question_config_project_fk" FOREIGN KEY ("survey_config_id","project_id") REFERENCES "survey_config"("id","project_id");--> statement-breakpoint
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "survey_answer" ADD CONSTRAINT "survey_answer_owner" CHECK (("project_id" is null) <> ("conversation_id" is null));--> statement-breakpoint
ALTER TABLE "survey_config" ADD CONSTRAINT "survey_config_owner" CHECK (("project_id" is null) <> ("conversation_id" is null));--> statement-breakpoint
ALTER TABLE "survey_question" ADD CONSTRAINT "survey_question_owner" CHECK (((("project_id" is null) <> ("conversation_id" is null)) and (("project_id" is null) = ("project_question_id" is null))));--> statement-breakpoint
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_owner" CHECK (("project_id" is null) <> ("conversation_id" is null));