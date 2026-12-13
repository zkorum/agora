-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET lock_timeout = '5s';
SET TIME ZONE 'UTC';
SET search_path = public, pg_temp;
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "conversation_export_artifact_shared_unique__v0125" ON "conversation_export_artifact" ("generation_id","file_type","audience") WHERE ((("subject_user_id" is null)) and ("subject_purged" = false));
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "conversation_polis_config_unique" ON "conversation" ("id","polis_config_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "conversation_ranking_config_unique" ON "conversation" ("id","ranking_config_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "opinion_content_id_opinion_unique" ON "opinion_content" ("id","opinion_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "opinion_id_conversation_unique" ON "opinion" ("id","conversation_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "conversation_email_update_slug_id_key" ON "conversation_email_update" ("slug_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "organization_membership_slug_id_key" ON "organization_membership" ("slug_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "organization_slug_id_key" ON "organization" ("slug_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "project_organization_attribution_slug_id_key" ON "project_organization_attribution" ("slug_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "project_slug_id_key" ON "project" ("slug_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "project_management_slug_id_key" ON "project" ("management_slug_id");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "comparison_answer_created_operation_unique" ON "comparison_answer" ("comparison_response_id","created_by_operation_id") WHERE ("created_by_operation_id" is not null);
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "comparison_answer_cancelled_operation_unique" ON "comparison_answer" ("comparison_response_id","cancelled_by_operation_id") WHERE ("cancelled_by_operation_id" is not null);
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "organization_localization_logo_media_asset_idx" ON "organization_localization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "organization_logo_media_asset_idx" ON "organization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "organization_cover_media_asset_idx" ON "organization" ("cover_media_asset_id") WHERE ("cover_media_asset_id" is not null);
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "project_content_banner_media_asset_idx" ON "project_content" ("banner_media_asset_id") WHERE ("banner_media_asset_id" is not null);
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "project_external_organization_logo_media_asset_idx" ON "project_external_organization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "user_account_deletion_deadline_idx" ON "user" ("deletion_requested_at","id") WHERE ("deletion_requested_at" is not null);
--> statement-breakpoint
RESET lock_timeout;
RESET search_path;
RESET TIME ZONE;
