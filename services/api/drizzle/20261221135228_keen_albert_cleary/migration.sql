ALTER TYPE "notification_type_enum" ADD VALUE 'follow_up_published';--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "follow_up_conversation_id" integer;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_follow_up_conversation_id_conversation_id_fkey" FOREIGN KEY ("follow_up_conversation_id") REFERENCES "conversation"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_follow_up_target" CHECK (("notification_type"::text = 'follow_up_published') = (("follow_up_conversation_id" is not null)));