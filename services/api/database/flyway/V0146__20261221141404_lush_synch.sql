ALTER TABLE "gathering_response" DROP CONSTRAINT "gathering_response_seed_author_check";--> statement-breakpoint
DROP INDEX "gathering_response_author_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_author_unique" ON "gathering_response" ("conversation_id","author_id") WHERE ("deleted_at" is null);--> statement-breakpoint
ALTER TABLE "gathering_config" ADD CONSTRAINT "gathering_new_responses_check" CHECK ((("gathering_mode" = 'amend') or ("allow_new_responses" = true)));--> statement-breakpoint
ALTER TABLE "gathering_response" DROP CONSTRAINT "gathering_response_author_check", ADD CONSTRAINT "gathering_response_author_check" CHECK (((("author_id" is not null)) or (("account_hidden_at" is not null))));--> statement-breakpoint
ALTER TABLE "gathering_response" DROP COLUMN "is_seed";
