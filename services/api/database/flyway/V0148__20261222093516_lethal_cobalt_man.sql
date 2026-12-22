CREATE TABLE "survey_geographic_choice" (
	"question_content_id" integer,
	"display_order" smallint,
	"edition" varchar(64) NOT NULL,
	"code" varchar(64),
	"outside" boolean NOT NULL,
	CONSTRAINT "survey_geographic_choice_pkey" PRIMARY KEY("question_content_id","display_order"),
	CONSTRAINT "survey_geographic_choice_outside" CHECK ("outside" = ("code" is null))
);
--> statement-breakpoint
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_crkQqTkFvMiV_fkey" FOREIGN KEY ("question_content_id") REFERENCES "survey_question_content"("id");--> statement-breakpoint
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_W0IFJhQZbkWV_fkey" FOREIGN KEY ("edition") REFERENCES "geographic_dataset"("edition");--> statement-breakpoint
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_area_fk" FOREIGN KEY ("edition","code") REFERENCES "geographic_area"("edition","code");