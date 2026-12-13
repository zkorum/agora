-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';

ALTER TABLE "conversation_email_update" VALIDATE CONSTRAINT "conversation_email_update_slug_id_present";
--> statement-breakpoint
ALTER TABLE "organization_membership" VALIDATE CONSTRAINT "organization_membership_slug_id_present";
--> statement-breakpoint
ALTER TABLE "organization" VALIDATE CONSTRAINT "organization_slug_id_present";
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" VALIDATE CONSTRAINT "project_organization_attribution_slug_id_present";
--> statement-breakpoint
ALTER TABLE "project" VALIDATE CONSTRAINT "project_slug_id_present";
--> statement-breakpoint
ALTER TABLE "project" VALIDATE CONSTRAINT "project_management_slug_id_present";
--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" VALIDATE CONSTRAINT "email_update_attempt_recipient_fk";
--> statement-breakpoint
ALTER TABLE "conversation_email_update" VALIDATE CONSTRAINT "conversation_email_update_mCIgKIb8fgVj_fkey";
--> statement-breakpoint
ALTER TABLE "organization_localization" VALIDATE CONSTRAINT "organization_localization_VOANdA5M2ChF_fkey";
--> statement-breakpoint
ALTER TABLE "organization" VALIDATE CONSTRAINT "organization_logo_media_asset_id_media_asset_id_fkey";
--> statement-breakpoint
ALTER TABLE "organization" VALIDATE CONSTRAINT "organization_cover_media_asset_id_media_asset_id_fkey";
--> statement-breakpoint
ALTER TABLE "project_content" VALIDATE CONSTRAINT "project_content_banner_media_asset_id_media_asset_id_fkey";
--> statement-breakpoint
ALTER TABLE "project_external_organization" VALIDATE CONSTRAINT "project_external_organization_uceF6fgB8MNN_fkey";
--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" VALIDATE CONSTRAINT "email_update_attempt_destination_check";
--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" VALIDATE CONSTRAINT "email_update_recipient_destination_check";
--> statement-breakpoint
ALTER TABLE "conversation_email_update" VALIDATE CONSTRAINT "conversation_email_update_slug_id_format";
--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_complaint_suppression" VALIDATE CONSTRAINT "conversation_email_update_complaint_user_check";
--> statement-breakpoint
ALTER TABLE "conversation_export_artifact" VALIDATE CONSTRAINT "conversation_export_artifact_detached_check";
--> statement-breakpoint
ALTER TABLE "conversation_export_request" VALIDATE CONSTRAINT "conversation_export_request_requester_check";
--> statement-breakpoint
ALTER TABLE "conversation" VALIDATE CONSTRAINT "conversation_community_results_visibility_check";
--> statement-breakpoint
ALTER TABLE "conversation" VALIDATE CONSTRAINT "conversation_qv_community_results_visibility_check";
--> statement-breakpoint
ALTER TABLE "event_ticket" VALIDATE CONSTRAINT "event_ticket_account_check";
--> statement-breakpoint
ALTER TABLE "organization_membership" VALIDATE CONSTRAINT "organization_membership_slug_id_format";
--> statement-breakpoint
ALTER TABLE "organization" VALIDATE CONSTRAINT "organization_slug_id_format";
--> statement-breakpoint
ALTER TABLE "organization" VALIDATE CONSTRAINT "organization_provisioning_origin_check";
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" VALIDATE CONSTRAINT "project_organization_attribution_slug_id_format";
--> statement-breakpoint
ALTER TABLE "project" VALIDATE CONSTRAINT "project_slug_id_format";
--> statement-breakpoint
ALTER TABLE "project" VALIDATE CONSTRAINT "project_management_slug_id_format";
--> statement-breakpoint
ALTER TABLE "project" VALIDATE CONSTRAINT "project_management_slug_not_invitation";
--> statement-breakpoint
ALTER TABLE "user" VALIDATE CONSTRAINT "user_account_deletion_check";
--> statement-breakpoint
ALTER TABLE "conversation_email_update_scope_safety_block" VALIDATE CONSTRAINT "conversation_email_update_safety_target_check";
