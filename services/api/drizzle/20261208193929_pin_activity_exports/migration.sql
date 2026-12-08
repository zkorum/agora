ALTER TYPE "export_failure_reason_enum" ADD VALUE 'snapshot_deleted';--> statement-breakpoint
ALTER TYPE "export_failure_reason_enum" ADD VALUE 'snapshot_incomplete';--> statement-breakpoint
CREATE TABLE "analysis_export_vote_source" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "analysis_export_vote_source_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"input_snapshot_id" integer NOT NULL,
	"participant_index" integer NOT NULL,
	"opinion_index" integer NOT NULL,
	"revision_id" integer,
	CONSTRAINT "analysis_export_vote_cell_unique" UNIQUE("input_snapshot_id","participant_index","opinion_index")
);
--> statement-breakpoint
CREATE TABLE "conversation_export_disclosure" (
	"conversation_id" integer PRIMARY KEY,
	"revision" bigint DEFAULT 0 NOT NULL,
	"prune_after" timestamp
);
--> statement-breakpoint
CREATE TABLE "survey_export_answer" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "survey_export_answer_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"snapshot_id" integer NOT NULL,
	"response_id" integer,
	"answer_id" integer,
	"question_content_id" integer,
	"option_content_id" integer,
	"option_selection_id" integer,
	"answer_text" text,
	"other_text" text,
	"completed" boolean NOT NULL,
	CONSTRAINT "survey_export_answer_scrubbed_check" CHECK ("response_id" IS NOT NULL OR ("answer_id" IS NULL AND "option_selection_id" IS NULL AND "answer_text" IS NULL AND "other_text" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "analysis_input_snapshot" ADD COLUMN "export_votes_revoked_at" timestamp;--> statement-breakpoint
ALTER TABLE "analysis_snapshot" ADD COLUMN "export_inputs_captured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "view_snapshot_id" integer;--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "snapshot_pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "waiting_closing_epoch" uuid;--> statement-breakpoint
ALTER TABLE "conversation_view_snapshot" ADD COLUMN "export_revoked_at" timestamp;--> statement-breakpoint
ALTER TABLE "conversation_view_snapshot" ADD COLUMN "export_activity_metadata" jsonb;--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ADD COLUMN "export_answers_captured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "analysis_export_vote_revision_idx" ON "analysis_export_vote_source" ("revision_id") WHERE ("revision_id" is not null);--> statement-breakpoint
CREATE INDEX "analysis_export_linked_input_idx" ON "analysis_export_vote_source" ("input_snapshot_id") WHERE ("revision_id" is not null);--> statement-breakpoint
CREATE INDEX "export_disclosure_prune_idx" ON "conversation_export_disclosure" ("prune_after") WHERE ("prune_after" is not null);--> statement-breakpoint
CREATE INDEX "export_generation_snapshot_idx" ON "conversation_export_generation" ("view_snapshot_id") WHERE ("view_snapshot_id" is not null);--> statement-breakpoint
CREATE INDEX "survey_export_answer_snapshot_idx" ON "survey_export_answer" ("snapshot_id");--> statement-breakpoint
CREATE INDEX "survey_export_linked_snapshot_idx" ON "survey_export_answer" ("snapshot_id") WHERE ("response_id" is not null);--> statement-breakpoint
CREATE INDEX "survey_export_answer_response_idx" ON "survey_export_answer" ("response_id") WHERE ("response_id" is not null);--> statement-breakpoint
CREATE INDEX "survey_export_answer_source_idx" ON "survey_export_answer" ("answer_id") WHERE ("answer_id" is not null);--> statement-breakpoint
CREATE INDEX "survey_export_answer_selection_idx" ON "survey_export_answer" ("option_selection_id") WHERE ("option_selection_id" is not null);--> statement-breakpoint
CREATE INDEX "survey_export_answer_question_idx" ON "survey_export_answer" ("question_content_id") WHERE ("question_content_id" is not null);--> statement-breakpoint
CREATE INDEX "survey_export_answer_option_idx" ON "survey_export_answer" ("option_content_id") WHERE ("option_content_id" is not null);--> statement-breakpoint
CREATE INDEX "vote_content_vote_idx" ON "vote_content" ("vote_id");--> statement-breakpoint
ALTER TABLE "analysis_export_vote_source" ADD CONSTRAINT "analysis_export_vote_source_YhfsyFn589JF_fkey" FOREIGN KEY ("input_snapshot_id") REFERENCES "analysis_input_snapshot"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "analysis_export_vote_source" ADD CONSTRAINT "analysis_export_vote_source_revision_id_vote_content_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "vote_content"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "conversation_export_disclosure" ADD CONSTRAINT "conversation_export_disclosure_lLdqQIRPADdc_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD CONSTRAINT "conversation_export_generation_NQWY5UuNFYL7_fkey" FOREIGN KEY ("view_snapshot_id") REFERENCES "conversation_view_snapshot"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "survey_export_answer" ADD CONSTRAINT "survey_export_answer_3H0u5hV0hIhL_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "survey_aggregate_snapshot"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "survey_export_answer" ADD CONSTRAINT "survey_export_answer_response_id_survey_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "survey_response"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "survey_export_answer" ADD CONSTRAINT "survey_export_answer_answer_id_survey_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "survey_answer"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "survey_export_answer" ADD CONSTRAINT "survey_export_answer_7pi4pzqtJgmX_fkey" FOREIGN KEY ("question_content_id") REFERENCES "survey_question_content"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "survey_export_answer" ADD CONSTRAINT "survey_export_answer_U8BmPwxmAzjS_fkey" FOREIGN KEY ("option_content_id") REFERENCES "survey_question_option_content"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "survey_export_answer" ADD CONSTRAINT "survey_export_answer_ON81MfBW610V_fkey" FOREIGN KEY ("option_selection_id") REFERENCES "survey_answer_option"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD CONSTRAINT "export_generation_snapshot_pin_check" CHECK (("view_snapshot_id" IS NULL OR "snapshot_pinned") AND ("waiting_closing_epoch" IS NULL OR NOT "snapshot_pinned"));