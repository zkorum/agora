ALTER TABLE "conversation_email_update" DROP CONSTRAINT "conversation_email_update_slug_id_format";--> statement-breakpoint
ALTER TABLE "organization" DROP CONSTRAINT "organization_slug_id_format";--> statement-breakpoint
ALTER TABLE "conversation_email_update" ALTER COLUMN "slug_id" SET DATA TYPE varchar(7) USING "slug_id"::varchar(7);--> statement-breakpoint
ALTER TABLE "conversation_email_update" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=');--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "slug_id" SET DATA TYPE varchar(7) USING "slug_id"::varchar(7);--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=');--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_short_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$');--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_short_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$');