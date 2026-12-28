CREATE TABLE "inbox_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL,
	"source_key" text NOT NULL,
	"kind" text NOT NULL,
	"project_id" integer,
	"conversation_id" integer,
	"organization_id" integer,
	"previous_role" "organization_role",
	"role" "organization_role",
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	CONSTRAINT "inbox_event_recipient_source" UNIQUE("user_id","source_key")
);
--> statement-breakpoint
CREATE INDEX "inbox_event_recipient_time" ON "inbox_event" ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "inbox_event" ADD CONSTRAINT "inbox_event_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_event" ADD CONSTRAINT "inbox_event_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "inbox_event" ADD CONSTRAINT "inbox_event_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "inbox_event" ADD CONSTRAINT "inbox_event_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");