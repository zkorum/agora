ALTER TABLE "project" DROP CONSTRAINT "project_management_slug_id_key";--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_slug_id_format";--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_management_slug_id_format";--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_management_slug_not_invitation";--> statement-breakpoint
ALTER TABLE "project" DROP COLUMN "management_slug_id";--> statement-breakpoint
ALTER TABLE "project" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=');