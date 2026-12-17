CREATE TABLE "activity_save_receipt" (
	"save_id" uuid PRIMARY KEY,
	"user_id" uuid NOT NULL,
	"draft_id" uuid,
	"revision" integer,
	"conversation_id" integer,
	CONSTRAINT "activity_save_receipt_target" CHECK (((((("draft_id" is not null)) and (("revision" is not null)) and ("revision" > 0) and (("conversation_id" is null)))) or (((("conversation_id" is not null)) and (("draft_id" is null)) and (("revision" is null))))))
);
--> statement-breakpoint
ALTER TABLE "activity_save_receipt" ADD CONSTRAINT "activity_save_receipt_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "activity_save_receipt" ADD CONSTRAINT "activity_save_receipt_draft_id_conversation_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "conversation_draft"("id");--> statement-breakpoint
ALTER TABLE "activity_save_receipt" ADD CONSTRAINT "activity_save_receipt_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");