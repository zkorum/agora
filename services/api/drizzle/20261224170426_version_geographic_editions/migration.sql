ALTER TABLE "geographic_area" ADD COLUMN "valid_from" integer;--> statement-breakpoint
ALTER TABLE "geographic_area" ADD COLUMN "valid_until" integer;--> statement-breakpoint
ALTER TABLE "geographic_dataset" ADD COLUMN "revision" integer;--> statement-breakpoint
ALTER TABLE "geographic_dataset" ADD COLUMN "committed_changes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_geographic_choice" ADD COLUMN "survey_edition" varchar(64);--> statement-breakpoint
ALTER TABLE "geographic_dataset" ALTER COLUMN "published_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "geographic_dataset" ADD CONSTRAINT "geographic_dataset_revision_key" UNIQUE("revision");--> statement-breakpoint
CREATE INDEX "geographic_area_code_idx" ON "geographic_area" ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "geographic_area_current_idx" ON "geographic_area" ("code") WHERE ((("valid_from" is not null)) and (("valid_until" is null)));--> statement-breakpoint
ALTER TABLE "geographic_area" ADD CONSTRAINT "geographic_area_valid_from_geographic_dataset_revision_fkey" FOREIGN KEY ("valid_from") REFERENCES "geographic_dataset"("revision");--> statement-breakpoint
ALTER TABLE "geographic_area" ADD CONSTRAINT "geographic_area_valid_until_geographic_dataset_revision_fkey" FOREIGN KEY ("valid_until") REFERENCES "geographic_dataset"("revision");--> statement-breakpoint
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_2nQytYwQXopU_fkey" FOREIGN KEY ("survey_edition") REFERENCES "geographic_dataset"("edition");--> statement-breakpoint
ALTER TABLE "geographic_area" ADD CONSTRAINT "geographic_area_valid_range" CHECK (((("valid_until" is null)) or (((("valid_from" is not null)) and ("valid_until" > "valid_from")))));