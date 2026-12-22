CREATE TABLE "geographic_area" (
	"edition" varchar(64),
	"code" varchar(64),
	"name" varchar(200) NOT NULL,
	"level" text NOT NULL,
	"ancestors" text[] NOT NULL,
	"search" text NOT NULL,
	CONSTRAINT "geographic_area_pkey" PRIMARY KEY("edition","code")
);
--> statement-breakpoint
CREATE TABLE "geographic_dataset" (
	"edition" varchar(64) PRIMARY KEY,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"area_count" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX "geographic_area_level_idx" ON "geographic_area" ("edition","level","name");--> statement-breakpoint
CREATE INDEX "geographic_area_ancestors_idx" ON "geographic_area" USING gin ("ancestors");--> statement-breakpoint
ALTER TABLE "geographic_area" ADD CONSTRAINT "geographic_area_edition_geographic_dataset_edition_fkey" FOREIGN KEY ("edition") REFERENCES "geographic_dataset"("edition");