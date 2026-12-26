ALTER TABLE "conversation_analysis_close" DROP CONSTRAINT "conversation_analysis_close_revision_check", ADD CONSTRAINT "conversation_analysis_close_revision_check" CHECK ((("source_revision" >= 0) and ("minimum_closing_result_revision" >= 0) and (((("served_result_revision" is null)) or ("served_result_revision" > 0)))));--> statement-breakpoint
ALTER TABLE "comparison_analysis_close" DROP CONSTRAINT "comparison_close_live_stats_snapshot_id_fk";--> statement-breakpoint
ALTER TABLE "comparison_analysis_close" DROP CONSTRAINT "comparison_close_served_stats_snapshot_id_fk";--> statement-breakpoint
ALTER TABLE "comparison_analysis_close" DROP COLUMN "live_stats_snapshot_id";--> statement-breakpoint
ALTER TABLE "comparison_analysis_close" DROP COLUMN "served_stats_snapshot_id";--> statement-breakpoint
ALTER TABLE "comparison_analysis_close" DROP COLUMN "failed_live_revision";--> statement-breakpoint
ALTER TABLE "conversation_analysis_close" DROP COLUMN "selected_input_mode";--> statement-breakpoint
ALTER TABLE "conversation_analysis_close" DROP COLUMN "requested_result_revision";--> statement-breakpoint
ALTER TABLE "conversation_analysis_close" DROP COLUMN "served_input_mode";--> statement-breakpoint
ALTER TABLE "conversation_analysis_close" DROP COLUMN "selection_revision";--> statement-breakpoint
ALTER TABLE "conversation" DROP COLUMN "default_closed_analysis_uses_live_inputs";--> statement-breakpoint
ALTER TABLE "conversation" DROP COLUMN "closing_analysis_uses_live_inputs";
