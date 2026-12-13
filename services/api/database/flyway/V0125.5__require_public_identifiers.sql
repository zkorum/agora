-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';

ALTER TABLE "conversation_email_update" ALTER COLUMN "slug_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update" DROP CONSTRAINT "conversation_email_update_slug_id_present";
--> statement-breakpoint
ALTER TABLE "organization_membership" ALTER COLUMN "slug_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_membership" DROP CONSTRAINT "organization_membership_slug_id_present";
--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "slug_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization" DROP CONSTRAINT "organization_slug_id_present";
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ALTER COLUMN "slug_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" DROP CONSTRAINT "project_organization_attribution_slug_id_present";
--> statement-breakpoint
ALTER TABLE "project" ALTER COLUMN "slug_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_slug_id_present";
--> statement-breakpoint
ALTER TABLE "project" ALTER COLUMN "management_slug_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_management_slug_id_present";
