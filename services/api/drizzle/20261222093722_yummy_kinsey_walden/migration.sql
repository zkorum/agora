ALTER TABLE "survey_geographic_choice" ADD COLUMN "option_id" integer NOT NULL;--> statement-breakpoint
CREATE INDEX "survey_geographic_choice_option_idx" ON "survey_geographic_choice" ("option_id");--> statement-breakpoint
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_EmNKBsNnzLKS_fkey" FOREIGN KEY ("option_id") REFERENCES "survey_question_option"("id");