ALTER TABLE "project_survey_answer" ADD COLUMN "option_text_values" jsonb;--> statement-breakpoint
ALTER TABLE "project_survey_answer" ADD COLUMN "write_in_version" uuid;--> statement-breakpoint
ALTER TABLE "survey_answer_option" ADD COLUMN "write_in" varchar(500);--> statement-breakpoint
ALTER TABLE "survey_answer_option" ADD COLUMN "write_in_version" uuid;--> statement-breakpoint
ALTER TABLE "survey_export_answer" ADD COLUMN "write_in_version" uuid;--> statement-breakpoint
ALTER TABLE "survey_question_option" ADD COLUMN "allows_text" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "project_survey_write_in_version_idx" ON "project_survey_answer" ("write_in_version") WHERE ("write_in_version" is not null);--> statement-breakpoint
CREATE INDEX "survey_export_write_in_idx" ON "survey_export_answer" ("write_in_version") WHERE ("write_in_version" is not null);--> statement-breakpoint
ALTER TABLE "project_survey_answer" ADD CONSTRAINT "project_survey_write_in_version" CHECK (("option_text_values" is null) = ("write_in_version" is null));--> statement-breakpoint
ALTER TABLE "survey_answer_option" ADD CONSTRAINT "survey_selection_write_in_version" CHECK (("write_in" is null) = ("write_in_version" is null));