ALTER TABLE "conversation_topic" DROP CONSTRAINT "conversation_topic_topic_id_topic_id_fk";--> statement-breakpoint
ALTER TABLE "followed_topic" DROP CONSTRAINT "followed_topic_topic_id_topic_id_fk";--> statement-breakpoint
DROP TABLE "conversation_topic";--> statement-breakpoint
DROP TABLE "followed_topic";--> statement-breakpoint
DROP TABLE "topic";--> statement-breakpoint
ALTER TABLE "survey_answer_option" DROP CONSTRAINT "survey_answer_option_text_byte_length_check";--> statement-breakpoint
ALTER TABLE "survey_answer_option" DROP CONSTRAINT "survey_answer_option_html_byte_length_check";--> statement-breakpoint
ALTER TABLE "survey_answer_option" DROP CONSTRAINT "survey_answer_option_text_pair_check";--> statement-breakpoint
ALTER TABLE "survey_question" ALTER COLUMN "question_type" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ALTER COLUMN "question_type" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "survey_question_type";--> statement-breakpoint
CREATE TYPE "survey_question_type" AS ENUM('choice');--> statement-breakpoint
ALTER TABLE "survey_question" ALTER COLUMN "question_type" SET DATA TYPE "survey_question_type" USING "question_type"::"survey_question_type";--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ALTER COLUMN "question_type" SET DATA TYPE "survey_question_type" USING "question_type"::"survey_question_type";--> statement-breakpoint
ALTER TABLE "survey_answer" DROP COLUMN "text_value_html";--> statement-breakpoint
ALTER TABLE "survey_answer" DROP COLUMN "text_value_plain_text";--> statement-breakpoint
ALTER TABLE "survey_answer_option" DROP COLUMN "text_value_plain_text";--> statement-breakpoint
ALTER TABLE "survey_answer_option" DROP COLUMN "text_value_html";--> statement-breakpoint
ALTER TABLE "survey_question_option" DROP COLUMN "allows_text";--> statement-breakpoint
ALTER TABLE "survey_export_answer" DROP CONSTRAINT "survey_export_answer_scrubbed_check", ADD CONSTRAINT "survey_export_answer_scrubbed_check" CHECK (((("response_id" is not null)) or (((("answer_id" is null)) and (("option_selection_id" is null))))));--> statement-breakpoint
ALTER TABLE "survey_export_answer" DROP COLUMN "answer_text";--> statement-breakpoint
ALTER TABLE "survey_export_answer" DROP COLUMN "other_text";
