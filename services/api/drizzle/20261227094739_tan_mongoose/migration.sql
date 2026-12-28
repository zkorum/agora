CREATE TABLE "conversation_inbox" (
	"conversation_id" integer PRIMARY KEY,
	"revision" bigint DEFAULT 0 NOT NULL,
	"participant_peak" integer DEFAULT 0 NOT NULL,
	"milestone" integer DEFAULT 0 NOT NULL,
	"milestone_at" timestamp(3)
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
CREATE TABLE "inbox_receipt" (
	"user_id" uuid,
	"conversation_id" integer,
	"kind" text,
	"revision" bigint NOT NULL,
	"previous_revision" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "inbox_receipt_pkey" PRIMARY KEY("user_id","conversation_id","kind")
);
--> statement-breakpoint
CREATE INDEX "inbox_contribution_revision_idx" ON "inbox_contribution" ("conversation_id","revision");--> statement-breakpoint
ALTER TABLE "conversation_inbox" ADD CONSTRAINT "conversation_inbox_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "inbox_contribution" ADD CONSTRAINT "inbox_contribution_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "inbox_receipt" ADD CONSTRAINT "inbox_receipt_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_receipt" ADD CONSTRAINT "inbox_receipt_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");