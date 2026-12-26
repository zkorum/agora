ALTER TABLE "qv_plural_result" DROP CONSTRAINT "qv_plural_result_A1iRW8kVRZnn_fkey";--> statement-breakpoint
ALTER TABLE "qv_plural_batch" DROP CONSTRAINT "plural_batch_capture_unique";--> statement-breakpoint
DROP INDEX "plural_result_frozen_unique";--> statement-breakpoint
ALTER TABLE "conversation_export_generation" DROP COLUMN "pinned_input_mode";--> statement-breakpoint
ALTER TABLE "qv_plural_batch" DROP COLUMN "input_mode";--> statement-breakpoint
ALTER TABLE "qv_plural_result" DROP COLUMN "input_mode";--> statement-breakpoint
ALTER TABLE "qv_plural_result" ADD CONSTRAINT "plural_result_frozen_unique" UNIQUE("option_id","snapshot_id");--> statement-breakpoint
ALTER TABLE "qv_plural_batch" ADD CONSTRAINT "plural_batch_capture_unique" UNIQUE("id","snapshot_id");--> statement-breakpoint
CREATE INDEX "plural_batch_scope_idx" ON "qv_plural_batch" ("close_id","id");--> statement-breakpoint
ALTER TABLE "qv_plural_result" ADD CONSTRAINT "qv_plural_result_PxNULnGfZPrR_fkey" FOREIGN KEY ("batch_id","snapshot_id") REFERENCES "qv_plural_batch"("id","snapshot_id");--> statement-breakpoint
DROP TYPE "analysis_input_mode";
