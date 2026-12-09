CREATE TYPE "public"."activity_export_format" AS ENUM('xlsx', 'parquet');--> statement-breakpoint
DROP INDEX "conversation_export_generation_processing_unique";--> statement-breakpoint
ALTER TABLE "conversation_export_artifact" ALTER COLUMN "file_size" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "analysis_input_snapshot" ADD COLUMN "vote_revision_digest" varchar(64);--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "format" "activity_export_format";--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "include_votes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "lease_token" uuid;--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "lease_expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "survey_aggregate_result" ADD COLUMN "respondent_count" integer;--> statement-breakpoint
CREATE INDEX "native_export_due_idx" ON "conversation_export_generation" USING btree ("next_attempt_at","id") WHERE "conversation_export_generation"."format" IS NOT NULL AND "conversation_export_generation"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "native_export_expired_lease_idx" ON "conversation_export_generation" USING btree ("lease_expires_at") WHERE "conversation_export_generation"."format" IS NOT NULL AND "conversation_export_generation"."status" = 'processing';--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_export_generation_processing_unique" ON "conversation_export_generation" USING btree ("conversation_id") WHERE "conversation_export_generation"."status" = 'processing' AND "conversation_export_generation"."format" IS NULL;--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD CONSTRAINT "export_generation_lease_pair" CHECK (("conversation_export_generation"."lease_token" IS NULL) = ("conversation_export_generation"."lease_expires_at" IS NULL));