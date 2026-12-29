CREATE TABLE "conversation_inbox" (
	"conversation_id" integer PRIMARY KEY,
	"revision" bigint DEFAULT 0 NOT NULL,
	"reached_milestone" integer DEFAULT 0 NOT NULL,
	"milestone" integer DEFAULT 0 NOT NULL,
	"milestone_at" timestamp(3),
	CONSTRAINT "conversation_inbox_milestone_check" CHECK ("reached_milestone" >= "milestone" AND "milestone" >= 0 AND ("milestone" = 0) = ("milestone_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "gathering_stats" (
	"conversation_id" integer PRIMARY KEY,
	"participant_count" integer NOT NULL,
	"revision" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "gathering_stats_count_check" CHECK ("participant_count" >= 0),
	CONSTRAINT "gathering_stats_revision_check" CHECK ("revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "inbox_contribution" (
	"conversation_id" integer,
	"contribution_slug_id" varchar(8),
	"created_revision" bigint,
	"revision" bigint NOT NULL,
	"updated_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_contribution_pkey" PRIMARY KEY("conversation_id","contribution_slug_id")
);
--> statement-breakpoint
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
CREATE TABLE "inbox_receipt" (
	"user_id" uuid,
	"conversation_id" integer,
	"kind" text,
	"revision" bigint NOT NULL,
	"previous_revision" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "inbox_receipt_pkey" PRIMARY KEY("user_id","conversation_id","kind")
);
--> statement-breakpoint
ALTER TABLE "conversation_email_update" DROP CONSTRAINT "conversation_email_update_slug_id_format";--> statement-breakpoint
ALTER TABLE "organization" DROP CONSTRAINT "organization_slug_id_format";--> statement-breakpoint
ALTER TABLE "conversation_email_update" ALTER COLUMN "slug_id" SET DATA TYPE varchar(7) USING "slug_id"::varchar(7);--> statement-breakpoint
ALTER TABLE "conversation_email_update" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=');--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "slug_id" SET DATA TYPE varchar(7) USING "slug_id"::varchar(7);--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=');--> statement-breakpoint
CREATE INDEX "inbox_contribution_revision_idx" ON "inbox_contribution" ("conversation_id","revision");--> statement-breakpoint
CREATE INDEX "inbox_event_recipient_time" ON "inbox_event" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "inbox_event_unread_idx" ON "inbox_event" ("user_id") WHERE NOT "is_read";--> statement-breakpoint
ALTER TABLE "conversation_inbox" ADD CONSTRAINT "conversation_inbox_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "gathering_stats" ADD CONSTRAINT "gathering_stats_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "inbox_contribution" ADD CONSTRAINT "inbox_contribution_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "inbox_event" ADD CONSTRAINT "inbox_event_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_event" ADD CONSTRAINT "inbox_event_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "inbox_event" ADD CONSTRAINT "inbox_event_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "inbox_event" ADD CONSTRAINT "inbox_event_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");--> statement-breakpoint
ALTER TABLE "inbox_receipt" ADD CONSTRAINT "inbox_receipt_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_receipt" ADD CONSTRAINT "inbox_receipt_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_short_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$');--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_short_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$');