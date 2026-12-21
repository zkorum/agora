ALTER TABLE "ranking_conversation_stats_snapshot" ADD COLUMN "survey_captured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ADD COLUMN "ranking_stats_snapshot_id" integer;--> statement-breakpoint
ALTER TABLE "survey_choice_capture" ADD COLUMN "ranking_input_snapshot_id" uuid;--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ALTER COLUMN "analysis_snapshot_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ADD CONSTRAINT "survey_aggregate_ranking_stats_unique" UNIQUE("ranking_stats_snapshot_id");--> statement-breakpoint
CREATE INDEX "survey_choice_capture_ranking_idx" ON "survey_choice_capture" ("ranking_input_snapshot_id") WHERE ("ranking_input_snapshot_id" is not null);--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ADD CONSTRAINT "survey_aggregate_ranking_stats_fk" FOREIGN KEY ("ranking_stats_snapshot_id","conversation_id") REFERENCES "ranking_conversation_stats_snapshot"("id","conversation_id");--> statement-breakpoint
ALTER TABLE "survey_choice_capture" ADD CONSTRAINT "survey_choice_capture_ranking_input_fk" FOREIGN KEY ("ranking_input_snapshot_id","conversation_id") REFERENCES "ranking_input_snapshot"("id","conversation_id");--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ADD CONSTRAINT "survey_aggregate_snapshot_one_result" CHECK (("analysis_snapshot_id" is null) <> ("ranking_stats_snapshot_id" is null));--> statement-breakpoint
ALTER TABLE "survey_choice_capture" DROP CONSTRAINT "survey_choice_capture_one_input", ADD CONSTRAINT "survey_choice_capture_one_input" CHECK (num_nonnulls("mapping_input_snapshot_id", "qv_input_snapshot_id", "ranking_input_snapshot_id") = 1);