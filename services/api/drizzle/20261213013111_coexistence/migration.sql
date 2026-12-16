CREATE TYPE "contribution_submission_status" AS ENUM('pending', 'approved', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TYPE "organization_invitation_email_feedback_kind" AS ENUM('accepted', 'rejected', 'bounce', 'complaint');--> statement-breakpoint
CREATE TYPE "organization_invitation_email_suppression_reason" AS ENUM('bounce', 'complaint');--> statement-breakpoint
CREATE TYPE "project_ownership_invitation_status" AS ENUM('pending', 'accepted', 'declined', 'revoked', 'expired');--> statement-breakpoint
ALTER TYPE "notification_type_enum" ADD VALUE 'contribution_decision';--> statement-breakpoint
CREATE TABLE "abuse_report_evidence" (
	"report_id" integer PRIMARY KEY,
	"snapshot" jsonb NOT NULL,
	"media_asset_id" integer,
	"released_at" timestamp(3)
);
--> statement-breakpoint
CREATE TABLE "abuse_report_action" (
	"report_id" integer,
	"decision_slug_id" uuid,
	"user_id" uuid,
	"actor_purged" boolean DEFAULT false NOT NULL,
	"action" text NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "abuse_report_action_pkey" PRIMARY KEY("report_id","decision_slug_id"),
	CONSTRAINT "abuse_report_action_actor_check" CHECK ("actor_purged" = (("user_id" is null))),
	CONSTRAINT "abuse_report_action_kind" CHECK ("action" in ('dismiss', 'move', 'hide', 'restore'))
);
--> statement-breakpoint
CREATE TABLE "abuse_report_request" (
	"slug_id" uuid PRIMARY KEY,
	"report_id" integer NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "abuse_report_site_review" (
	"report_id" integer PRIMARY KEY,
	"slug_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"hold_reference" text,
	"restriction_ends_at" timestamp(3),
	"opened_at" timestamp(3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "abuse_report" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "abuse_report_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"reporter_user_id" uuid,
	"opinion_id" integer,
	"response_id" integer,
	"item_id" integer,
	"conversation_id" integer,
	"project_id" integer,
	"organization_id" integer,
	"reported_user_id" uuid,
	"reported_user_purged" boolean DEFAULT false NOT NULL,
	"target_field" text NOT NULL,
	"source_version" uuid,
	"reason" text NOT NULL,
	"explanation" varchar(2000),
	"legacy_reference" text UNIQUE,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"site_status" text DEFAULT 'received' NOT NULL,
	"site_resolved_at" timestamp(3),
	CONSTRAINT "abuse_report_one_target" CHECK (num_nonnulls("opinion_id", "response_id", "item_id", "conversation_id", "project_id", "organization_id", "reported_user_id") + "reported_user_purged"::integer = 1),
	CONSTRAINT "abuse_report_reason" CHECK ("reason" in ('off_topic', 'duplicate', 'misleading', 'spam', 'inappropriate', 'harassment', 'doxing', 'impersonation', 'malicious_link', 'illegal', 'facilitator_misconduct', 'other')),
	CONSTRAINT "abuse_report_site_status" CHECK ("site_status" in ('received', 'reviewing', 'action', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "account_deletion_receipt" (
	"device_digest" varchar(64) PRIMARY KEY,
	"created_at" timestamp(3) DEFAULT (clock_timestamp() AT TIME ZONE 'UTC') NOT NULL,
	"expires_at" timestamp(3) NOT NULL,
	CONSTRAINT "account_deletion_receipt_digest_check" CHECK ("device_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "account_deletion_receipt_expiry_check" CHECK (((isfinite("created_at")) and ("expires_at" > "created_at") and (isfinite("expires_at"))))
);
--> statement-breakpoint
CREATE TABLE "account_purge_task" (
	"user_id" uuid PRIMARY KEY,
	"journal_entry_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"phase" text DEFAULT 'journal' NOT NULL,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp(3) DEFAULT (clock_timestamp() AT TIME ZONE 'UTC') NOT NULL,
	"lease_token" uuid,
	"lease_expires_at" timestamp(3),
	CONSTRAINT "account_purge_phase_check" CHECK ("phase" in ('journal', 'participation', 'provenance', 'private_data', 'finalize')),
	CONSTRAINT "account_purge_retry_check" CHECK ((("failure_count" >= 0) and (isfinite("next_attempt_at")))),
	CONSTRAINT "account_purge_lease_check" CHECK (((((("lease_token" is null)) and (("lease_expires_at" is null)))) or (((("lease_token" is not null)) and (("lease_expires_at" is not null)) and (isfinite("lease_expires_at"))))))
);
--> statement-breakpoint
CREATE TABLE "activity_survey_save" (
	"save_id" uuid PRIMARY KEY,
	"conversation_id" integer NOT NULL,
	"user_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_preference_receipt" (
	"digest" varchar(64) PRIMARY KEY,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "facilitator_report_review" (
	"report_id" integer PRIMARY KEY,
	"slug_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"status" text DEFAULT 'open' NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp(3),
	"decision_slug_id" uuid,
	CONSTRAINT "facilitator_report_status" CHECK ((((("status" = 'open') and (("reviewed_at" is null)) and (("decision_slug_id" is null)) and (("reviewed_by_user_id" is null)))) or ((("status" in ('dismissed', 'moderated', 'unavailable')) and (("reviewed_at" is not null)) and (("decision_slug_id" is not null))))))
);
--> statement-breakpoint
CREATE TABLE "gathering_response_submission_answer" (
	"config_id" integer NOT NULL,
	"submission_id" integer,
	"field_id" uuid,
	"value" text NOT NULL,
	CONSTRAINT "gathering_response_submission_answer_pkey" PRIMARY KEY("submission_id","field_id"),
	CONSTRAINT "gathering_submission_answer_value_length" CHECK (char_length("value") <= 5000)
);
--> statement-breakpoint
CREATE TABLE "gathering_response_submission" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gathering_response_submission_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(22) NOT NULL UNIQUE,
	"conversation_id" integer NOT NULL,
	"author_id" uuid,
	"status" "contribution_submission_status" DEFAULT 'pending'::"contribution_submission_status" NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"base_content_id" integer,
	"published_content_id" integer,
	"reviewed_by_user_id" uuid,
	"reviewer_purged" boolean DEFAULT false NOT NULL,
	"rejection_reason" varchar(1000),
	"resolved_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) DEFAULT now() NOT NULL,
	"config_id" integer NOT NULL,
	"response_id" integer,
	CONSTRAINT "gathering_response_submission_config_id_unique" UNIQUE("config_id","id"),
	CONSTRAINT "gathering_response_submission_slug_check" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "gathering_response_submission_revision_check" CHECK ("revision" >= 1),
	CONSTRAINT "gathering_response_submission_pending_author_check" CHECK ((("status" <> 'pending') or (("author_id" is not null)))),
	CONSTRAINT "gathering_response_submission_state_check" CHECK (
            ("status" = 'approved') = ("published_content_id" IS NOT NULL)
            AND ("status" = 'pending') = ("resolved_at" IS NULL)
            AND ("status" IN ('approved', 'rejected')) =
                ("reviewed_by_user_id" IS NOT NULL OR "reviewer_purged")
            AND NOT ("reviewed_by_user_id" IS NOT NULL AND "reviewer_purged")
            AND ("status" = 'rejected' OR "rejection_reason" IS NULL)
            AND ("response_id" IS NOT NULL) =
                ("base_content_id" IS NOT NULL OR "published_content_id" IS NOT NULL)
            AND ("base_content_id" IS NULL OR "published_content_id" IS NULL
                 OR "base_content_id" <> "published_content_id")
        )
);
--> statement-breakpoint
CREATE TABLE "guest_sign_in" (
	"did_write" varchar(1000) PRIMARY KEY,
	"attempt_id" uuid NOT NULL UNIQUE,
	"guest_user_id" uuid,
	"user_id" uuid,
	"method" text NOT NULL,
	"credential_id" integer,
	"state" text NOT NULL,
	"expires_at" timestamp(3) NOT NULL,
	CONSTRAINT "guest_sign_in_method" CHECK ("method" in ('email', 'phone', 'passport')),
	CONSTRAINT "guest_sign_in_state" CHECK ((((("state" = 'review') and (("credential_id" is not null)) and (("guest_user_id" is not null)) and (("user_id" is not null)) and ("guest_user_id" <> "user_id"))) or ((("state" = 'merged') and (("credential_id" is null)) and (("guest_user_id" is not null)) and (("user_id" is not null)) and ("guest_user_id" <> "user_id"))) or ((("state" = 'deleted') and (("credential_id" is null)) and (("guest_user_id" is null)) and (("user_id" is not null)))) or ((("state" = 'cancelled') and (("credential_id" is null)) and (("guest_user_id" is null)) and (("user_id" is null))))))
);
--> statement-breakpoint
CREATE TABLE "mapping_setup_save" (
	"save_id" uuid PRIMARY KEY,
	"conversation_id" integer NOT NULL,
	"user_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_asset" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "media_asset_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(22) NOT NULL UNIQUE,
	"uploaded_by_user_id" uuid,
	"uploader_purged" boolean DEFAULT false NOT NULL,
	"organization_id" integer,
	"project_id" integer,
	"expires_at" timestamp with time zone NOT NULL,
	"ready_at" timestamp with time zone,
	"attached_at" timestamp with time zone,
	"retired_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "media_asset_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "media_asset_uploader_check" CHECK ("uploader_purged" = (("uploaded_by_user_id" is null))),
	CONSTRAINT "media_asset_scope_xor" CHECK (num_nonnulls("organization_id", "project_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "notification_contribution_decision" (
	"notification_id" integer PRIMARY KEY,
	"decision" text NOT NULL,
	"opinion_submission_id" integer UNIQUE,
	"prioritization_item_submission_id" integer UNIQUE,
	"gathering_response_submission_id" integer UNIQUE,
	"opinion_content_id" integer,
	"ranking_item_content_id" integer,
	"gathering_response_content_id" integer,
	CONSTRAINT "notification_decision_target" CHECK ((((("decision" in ('approved', 'rejected')) and (num_nonnulls("opinion_submission_id", "prioritization_item_submission_id", "gathering_response_submission_id") = 1) and (("opinion_content_id" is null)) and (("ranking_item_content_id" is null)) and (("gathering_response_content_id" is null)))) or ((("decision" in ('moved', 'restored')) and (num_nonnulls("opinion_content_id", "ranking_item_content_id", "gathering_response_content_id") = 1) and (("opinion_submission_id" is null)) and (("prioritization_item_submission_id" is null)) and (("gathering_response_submission_id" is null))))))
);
--> statement-breakpoint
CREATE TABLE "opinion_submission" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "opinion_submission_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(22) NOT NULL UNIQUE,
	"conversation_id" integer NOT NULL,
	"author_id" uuid,
	"status" "contribution_submission_status" DEFAULT 'pending'::"contribution_submission_status" NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"base_content_id" integer,
	"published_content_id" integer,
	"reviewed_by_user_id" uuid,
	"reviewer_purged" boolean DEFAULT false NOT NULL,
	"rejection_reason" varchar(1000),
	"resolved_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) DEFAULT now() NOT NULL,
	"polis_config_id" integer NOT NULL,
	"opinion_id" integer,
	"content" text NOT NULL,
	CONSTRAINT "opinion_submission_slug_check" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "opinion_submission_revision_check" CHECK ("revision" >= 1),
	CONSTRAINT "opinion_submission_pending_author_check" CHECK ((("status" <> 'pending') or (("author_id" is not null)))),
	CONSTRAINT "opinion_submission_state_check" CHECK (
            ("status" = 'approved') = ("published_content_id" IS NOT NULL)
            AND ("status" = 'pending') = ("resolved_at" IS NULL)
            AND ("status" IN ('approved', 'rejected')) =
                ("reviewed_by_user_id" IS NOT NULL OR "reviewer_purged")
            AND NOT ("reviewed_by_user_id" IS NOT NULL AND "reviewer_purged")
            AND ("status" = 'rejected' OR "rejection_reason" IS NULL)
            AND ("opinion_id" IS NOT NULL) =
                ("base_content_id" IS NOT NULL OR "published_content_id" IS NOT NULL)
            AND ("base_content_id" IS NULL OR "published_content_id" IS NULL
                 OR "base_content_id" <> "published_content_id")
        ),
	CONSTRAINT "opinion_submission_content_size" CHECK (octet_length("content") BETWEEN 1 AND 16384)
);
--> statement-breakpoint
CREATE TABLE "organization_handle" (
	"handle" varchar(65) PRIMARY KEY,
	"organization_id" integer NOT NULL,
	"is_current" boolean NOT NULL,
	CONSTRAINT "organization_handle_format" CHECK ("handle" ~ '^[a-z0-9_]+(-[a-z0-9_]+)*$' AND "handle" ~ '[a-z0-9]')
);
--> statement-breakpoint
CREATE TABLE "organization_invitation_email_attempt" (
	"id" uuid PRIMARY KEY,
	"invitation_id" uuid NOT NULL,
	"recipient_digest" varchar(64),
	"created_at" timestamp(3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_invitation_email_feedback" (
	"message_id" varchar(191) PRIMARY KEY,
	"attempt_id" uuid NOT NULL,
	"kind" "organization_invitation_email_feedback_kind" NOT NULL,
	"recipient_digest" varchar(64),
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"processed_at" timestamp(3),
	CONSTRAINT "org_invitation_email_feedback_digest_check" CHECK (((("recipient_digest" is null)) or (((("processed_at" is null)) and ("kind" in ('bounce', 'complaint'))))))
);
--> statement-breakpoint
CREATE TABLE "organization_invitation_email_suppression" (
	"recipient_digest" varchar(64) PRIMARY KEY,
	"reason" "organization_invitation_email_suppression_reason" NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prioritization_item_submission" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "prioritization_item_submission_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(22) NOT NULL UNIQUE,
	"conversation_id" integer NOT NULL,
	"author_id" uuid,
	"status" "contribution_submission_status" DEFAULT 'pending'::"contribution_submission_status" NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"base_content_id" integer,
	"published_content_id" integer,
	"reviewed_by_user_id" uuid,
	"reviewer_purged" boolean DEFAULT false NOT NULL,
	"rejection_reason" varchar(1000),
	"resolved_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) DEFAULT now() NOT NULL,
	"ranking_config_id" integer NOT NULL,
	"ranking_item_id" integer,
	"content" text NOT NULL,
	CONSTRAINT "prioritization_item_submission_slug_check" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "prioritization_item_submission_revision_check" CHECK ("revision" >= 1),
	CONSTRAINT "prioritization_item_submission_pending_author_check" CHECK ((("status" <> 'pending') or (("author_id" is not null)))),
	CONSTRAINT "prioritization_item_submission_state_check" CHECK (
            ("status" = 'approved') = ("published_content_id" IS NOT NULL)
            AND ("status" = 'pending') = ("resolved_at" IS NULL)
            AND ("status" IN ('approved', 'rejected')) =
                ("reviewed_by_user_id" IS NOT NULL OR "reviewer_purged")
            AND NOT ("reviewed_by_user_id" IS NOT NULL AND "reviewer_purged")
            AND ("status" = 'rejected' OR "rejection_reason" IS NULL)
            AND ("ranking_item_id" IS NOT NULL) =
                ("base_content_id" IS NOT NULL OR "published_content_id" IS NOT NULL)
            AND ("base_content_id" IS NULL OR "published_content_id" IS NULL
                 OR "base_content_id" <> "published_content_id")
        ),
	CONSTRAINT "prioritization_item_submission_content_size" CHECK (octet_length("content") BETWEEN 1 AND 16384)
);
--> statement-breakpoint
CREATE TABLE "project_conversation_order" (
	"project_id" integer PRIMARY KEY,
	"revision" integer DEFAULT 0 NOT NULL,
	"management_revision" integer DEFAULT 0 NOT NULL,
	"activity_order" text[] DEFAULT '{}'::text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_conversation_position" (
	"conversation_id" integer PRIMARY KEY,
	"project_id" integer NOT NULL,
	"position" integer,
	CONSTRAINT "project_conversation_position_nonnegative" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "project_ownership_invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL UNIQUE,
	"project_id" integer NOT NULL,
	"inviting_organization_id" integer NOT NULL,
	"target_organization_id" integer NOT NULL,
	"created_by_user_id" uuid,
	"resolved_by_user_id" uuid,
	"status" "project_ownership_invitation_status" DEFAULT 'pending'::"project_ownership_invitation_status" NOT NULL,
	"accepted_ownership_id" integer UNIQUE,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"expires_at" timestamp(3) NOT NULL,
	"resolved_at" timestamp(3),
	CONSTRAINT "project_ownership_invite_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "project_ownership_invite_distinct_orgs" CHECK ("inviting_organization_id" <> "target_organization_id"),
	CONSTRAINT "project_ownership_invite_expiry_check" CHECK ("expires_at" > "created_at"),
	CONSTRAINT "project_ownership_invite_resolution_check" CHECK ((((("status" = 'pending') and (("resolved_at" is null)) and (("resolved_by_user_id" is null)))) or ((("status" <> 'pending') and (("resolved_at" is not null)) and ("resolved_at" >= "created_at"))))),
	CONSTRAINT "project_ownership_invite_acceptance_check" CHECK ((((("status" = 'accepted') and (("accepted_ownership_id" is not null)))) or ((("status" <> 'accepted') and (("accepted_ownership_id" is null))))))
);
--> statement-breakpoint
CREATE TABLE "project_public_slug" (
	"slug" varchar(65) PRIMARY KEY,
	"project_id" integer NOT NULL,
	"is_current" boolean NOT NULL,
	CONSTRAINT "project_public_slug_format" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "signup_outcome" (
	"user_id" uuid PRIMARY KEY,
	"attempt_id" uuid NOT NULL UNIQUE,
	"organization_id" integer NOT NULL,
	"project_id" integer NOT NULL UNIQUE,
	"initial_username" varchar(20) NOT NULL,
	"initial_handle" varchar(65) NOT NULL,
	"username_confirmed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
DROP TABLE "analysis_survey_choice";--> statement-breakpoint
ALTER TABLE "organization" DROP CONSTRAINT "organization_account_retirement_check";--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_account_retirement_check";--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_recovery_lifecycle_check";--> statement-breakpoint
ALTER TABLE "email" DROP CONSTRAINT "email_recovery_reservation_check";--> statement-breakpoint
ALTER TABLE "phone" DROP CONSTRAINT "phone_recovery_reservation_check";--> statement-breakpoint
ALTER TABLE "zk_passport" DROP CONSTRAINT "zk_passport_recovery_reservation_check";--> statement-breakpoint
ALTER TABLE "comparison_answer" ADD COLUMN "created_by_operation_id" uuid;--> statement-breakpoint
ALTER TABLE "comparison_answer" ADD COLUMN "cancelled_by_operation_id" uuid;--> statement-breakpoint
ALTER TABLE "comparison_item_moderation" ADD COLUMN "site_decision" boolean;--> statement-breakpoint
ALTER TABLE "conversation_draft" ADD COLUMN "slug_id" varchar(7) DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=') NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt_conversation" ADD COLUMN "link_included" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_scope_safety_block" ADD COLUMN "facilitator_purged" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD COLUMN "slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_complaint_suppression" ADD COLUMN "user_purged" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_export_artifact" ADD COLUMN "subject_purged" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "pre_moderation_enabled_override" boolean;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "community_results_visibility" text;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "default_closed_analysis_uses_live_inputs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "closing_analysis_uses_live_inputs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "logout_all_operation_id" uuid;--> statement-breakpoint
ALTER TABLE "gathering_moderation" ADD COLUMN "site_decision" boolean;--> statement-breakpoint
ALTER TABLE "opinion_moderation" ADD COLUMN "site_decision" boolean;--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "inviting_ownership_id" integer;--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "accepted_ownership_id" integer;--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "resolved_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "recipient_purged" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_localization" ADD COLUMN "logo_media_asset_id" integer;--> statement-breakpoint
ALTER TABLE "organization_localization" ADD COLUMN "inherit_default_logo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_membership" ADD COLUMN "slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "auto_provisioned_user_purged" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "logo_media_asset_id" integer;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "cover_media_asset_id" integer;--> statement-breakpoint
ALTER TABLE "project_content" ADD COLUMN "banner_media_asset_id" integer;--> statement-breakpoint
ALTER TABLE "project_external_organization" ADD COLUMN "logo_media_asset_id" integer;--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ADD COLUMN "slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL;--> statement-breakpoint
ALTER TABLE "project_survey_question_identity" ADD COLUMN "slug_id" varchar(8) DEFAULT left(rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '='), 8) NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "slug_id" varchar(7) DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=') NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "pre_moderation_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "qv_input_snapshot" ADD COLUMN "survey_report" jsonb;--> statement-breakpoint
ALTER TABLE "organization" DROP COLUMN "retired_for_account_deletion_at";--> statement-breakpoint
ALTER TABLE "project" DROP COLUMN "retired_for_account_deletion_at";--> statement-breakpoint
ALTER TABLE "email" DROP COLUMN "reserved_for_recovery";--> statement-breakpoint
ALTER TABLE "phone" DROP COLUMN "reserved_for_recovery";--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "recoverable_until";--> statement-breakpoint
ALTER TABLE "zk_passport" DROP COLUMN "reserved_for_recovery";--> statement-breakpoint
ALTER TABLE "event_ticket" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_export_request" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" ALTER COLUMN "email_credential_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" ALTER COLUMN "email_snapshot" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ALTER COLUMN "materialized_email_credential_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ALTER COLUMN "materialized_email_snapshot" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ALTER COLUMN "display_language" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update" ALTER COLUMN "authorizing_premium_feature_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_complaint_suppression" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_conversation_preference" ALTER COLUMN "enabled" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_invitation" ALTER COLUMN "role" DROP NOT NULL;--> statement-breakpoint
DROP INDEX "phone_hash_active_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "phone_hash_active_unique" ON "phone" ("phone_hash") WHERE "is_deleted" = false;--> statement-breakpoint
DROP INDEX "zk_passport_nullifier_active_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "zk_passport_nullifier_active_unique" ON "zk_passport" ("nullifier") WHERE "is_deleted" = false;--> statement-breakpoint
DROP INDEX "email_active_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "email_active_unique" ON "email" ("email") WHERE "is_deleted" = false;--> statement-breakpoint
DROP INDEX "conversation_export_artifact_shared_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_export_artifact_shared_unique" ON "conversation_export_artifact" ("generation_id","file_type","audience") WHERE ((("subject_user_id" is null)) and ("subject_purged" = false));--> statement-breakpoint
DROP INDEX "gathering_response_author_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_author_unique" ON "gathering_response" ("conversation_id","author_id") WHERE (("is_seed" = false) and (("deleted_at" is null)));--> statement-breakpoint
DROP INDEX "organization_invitation_pending_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitation_pending_unique" ON "organization_invitation" ("organization_id","recipient_email") WHERE (("status" = 'pending') and (("inviting_ownership_id" is null)));--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_polis_config_unique" UNIQUE("id","polis_config_id");--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_ranking_config_unique" UNIQUE("id","ranking_config_id");--> statement-breakpoint
ALTER TABLE "opinion_content" ADD CONSTRAINT "opinion_content_id_opinion_unique" UNIQUE("id","opinion_id");--> statement-breakpoint
ALTER TABLE "opinion" ADD CONSTRAINT "opinion_id_conversation_unique" UNIQUE("id","conversation_id");--> statement-breakpoint
ALTER TABLE "project_survey_question_identity" ADD CONSTRAINT "project_survey_question_project_slug_key" UNIQUE("project_id","slug_id");--> statement-breakpoint
ALTER TABLE "conversation_draft" ADD CONSTRAINT "conversation_draft_slug_id_key" UNIQUE("slug_id");--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_slug_id_key" UNIQUE("slug_id");--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_slug_id_key" UNIQUE("slug_id");--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_accepted_ownership_id_key" UNIQUE("accepted_ownership_id");--> statement-breakpoint
ALTER TABLE "organization_membership" ADD CONSTRAINT "organization_membership_slug_id_key" UNIQUE("slug_id");--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_slug_id_key" UNIQUE("slug_id");--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ADD CONSTRAINT "project_organization_attribution_slug_id_key" UNIQUE("slug_id");--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_slug_id_key" UNIQUE("slug_id");--> statement-breakpoint
CREATE INDEX "abuse_evidence_asset" ON "abuse_report_evidence" ("media_asset_id") WHERE ("released_at" is null);--> statement-breakpoint
CREATE INDEX "abuse_report_request_report_created_idx" ON "abuse_report_request" ("report_id","created_at");--> statement-breakpoint
CREATE INDEX "abuse_report_reporter" ON "abuse_report" ("reporter_user_id","id");--> statement-breakpoint
CREATE INDEX "abuse_report_opinion" ON "abuse_report" ("opinion_id");--> statement-breakpoint
CREATE INDEX "abuse_report_response" ON "abuse_report" ("response_id");--> statement-breakpoint
CREATE INDEX "abuse_report_item" ON "abuse_report" ("item_id");--> statement-breakpoint
CREATE INDEX "account_deletion_receipt_expiry_idx" ON "account_deletion_receipt" ("expires_at");--> statement-breakpoint
CREATE INDEX "account_purge_due_idx" ON "account_purge_task" ("next_attempt_at","user_id") WHERE ("lease_token" is null);--> statement-breakpoint
CREATE INDEX "account_purge_expired_lease_idx" ON "account_purge_task" ("lease_expires_at","user_id") WHERE ("lease_token" is not null);--> statement-breakpoint
CREATE UNIQUE INDEX "comparison_answer_created_operation_unique" ON "comparison_answer" ("comparison_response_id","created_by_operation_id") WHERE ("created_by_operation_id" is not null);--> statement-breakpoint
CREATE UNIQUE INDEX "comparison_answer_cancelled_operation_unique" ON "comparison_answer" ("comparison_response_id","cancelled_by_operation_id") WHERE ("cancelled_by_operation_id" is not null);--> statement-breakpoint
CREATE INDEX "facilitator_report_decision" ON "facilitator_report_review" ("decision_slug_id");--> statement-breakpoint
CREATE INDEX "gathering_response_submission_queue_idx" ON "gathering_response_submission" ("conversation_id","status","id");--> statement-breakpoint
CREATE INDEX "gathering_response_submission_receipt_idx" ON "gathering_response_submission" ("author_id","conversation_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_submission_published_unique" ON "gathering_response_submission" ("published_content_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_submission_pending_edit_unique" ON "gathering_response_submission" ("response_id") WHERE (("status" = 'pending') and (("response_id" is not null)));--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_submission_pending_author_unique" ON "gathering_response_submission" ("conversation_id","author_id") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "media_asset_pending_cleanup_idx" ON "media_asset" ("expires_at") WHERE ("deleted_at" is null);--> statement-breakpoint
CREATE INDEX "opinion_submission_queue_idx" ON "opinion_submission" ("conversation_id","status","id");--> statement-breakpoint
CREATE INDEX "opinion_submission_receipt_idx" ON "opinion_submission" ("author_id","conversation_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "opinion_submission_published_unique" ON "opinion_submission" ("published_content_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opinion_submission_pending_edit_unique" ON "opinion_submission" ("opinion_id") WHERE (("status" = 'pending') and (("opinion_id" is not null)));--> statement-breakpoint
CREATE UNIQUE INDEX "organization_one_current_handle" ON "organization_handle" ("organization_id") WHERE "is_current" = true;--> statement-breakpoint
CREATE INDEX "org_invitation_email_attempt_retention_idx" ON "organization_invitation_email_attempt" ("created_at","id") WHERE ("recipient_digest" is not null);--> statement-breakpoint
CREATE INDEX "org_invitation_email_feedback_pending_idx" ON "organization_invitation_email_feedback" ("created_at","message_id") WHERE ("processed_at" is null);--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitation_ownership_pending_unique" ON "organization_invitation" ("inviting_ownership_id","recipient_email") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "organization_invitation_expiry_idx" ON "organization_invitation" ("expires_at","id") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "organization_localization_logo_media_asset_idx" ON "organization_localization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);--> statement-breakpoint
CREATE INDEX "organization_logo_media_asset_idx" ON "organization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);--> statement-breakpoint
CREATE INDEX "organization_cover_media_asset_idx" ON "organization" ("cover_media_asset_id") WHERE ("cover_media_asset_id" is not null);--> statement-breakpoint
CREATE INDEX "prioritization_item_submission_queue_idx" ON "prioritization_item_submission" ("conversation_id","status","id");--> statement-breakpoint
CREATE INDEX "prioritization_item_submission_receipt_idx" ON "prioritization_item_submission" ("author_id","conversation_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "prioritization_item_submission_published_unique" ON "prioritization_item_submission" ("published_content_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prioritization_item_submission_pending_edit_unique" ON "prioritization_item_submission" ("ranking_item_id") WHERE (("status" = 'pending') and (("ranking_item_id" is not null)));--> statement-breakpoint
CREATE INDEX "project_content_banner_media_asset_idx" ON "project_content" ("banner_media_asset_id") WHERE ("banner_media_asset_id" is not null);--> statement-breakpoint
CREATE INDEX "project_conversation_position_idx" ON "project_conversation_position" ("project_id","position") WHERE ("position" is not null);--> statement-breakpoint
CREATE INDEX "project_external_organization_logo_media_asset_idx" ON "project_external_organization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);--> statement-breakpoint
CREATE UNIQUE INDEX "project_ownership_invite_pending_unique" ON "project_ownership_invitation" ("project_id","target_organization_id") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "project_ownership_invite_target_pending_idx" ON "project_ownership_invitation" ("target_organization_id","created_at") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "project_ownership_invite_project_source_idx" ON "project_ownership_invitation" ("project_id","inviting_organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_public_slug_one_current_per_project" ON "project_public_slug" ("project_id") WHERE "is_current" = true;--> statement-breakpoint
CREATE INDEX "user_account_deletion_deadline_idx" ON "user" ("deletion_requested_at","id") WHERE ("deletion_requested_at" is not null);--> statement-breakpoint
ALTER TABLE "abuse_report_evidence" ADD CONSTRAINT "abuse_report_evidence_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");--> statement-breakpoint
ALTER TABLE "abuse_report_evidence" ADD CONSTRAINT "abuse_report_evidence_media_asset_id_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_asset"("id");--> statement-breakpoint
ALTER TABLE "abuse_report_action" ADD CONSTRAINT "abuse_report_action_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");--> statement-breakpoint
ALTER TABLE "abuse_report_action" ADD CONSTRAINT "abuse_report_action_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "abuse_report_request" ADD CONSTRAINT "abuse_report_request_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");--> statement-breakpoint
ALTER TABLE "abuse_report_site_review" ADD CONSTRAINT "abuse_report_site_review_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_reporter_user_id_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_opinion_id_opinion_id_fkey" FOREIGN KEY ("opinion_id") REFERENCES "opinion"("id");--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_response_id_gathering_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "gathering_response"("id");--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_item_id_ranking_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "ranking_item"("id");--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_reported_user_id_user_id_fkey" FOREIGN KEY ("reported_user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "account_purge_task" ADD CONSTRAINT "account_purge_task_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "activity_survey_save" ADD CONSTRAINT "activity_survey_save_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "activity_survey_save" ADD CONSTRAINT "activity_survey_save_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" ADD CONSTRAINT "email_update_attempt_recipient_fk" FOREIGN KEY ("recipient_id") REFERENCES "conversation_email_update_recipient"("id");--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_mCIgKIb8fgVj_fkey" FOREIGN KEY ("authorizing_organization_id") REFERENCES "organization"("id");--> statement-breakpoint
ALTER TABLE "facilitator_report_review" ADD CONSTRAINT "facilitator_report_review_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");--> statement-breakpoint
ALTER TABLE "facilitator_report_review" ADD CONSTRAINT "facilitator_report_review_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "gathering_response_submission_answer" ADD CONSTRAINT "gathering_submission_answer_submission_fk" FOREIGN KEY ("config_id","submission_id") REFERENCES "gathering_response_submission"("config_id","id");--> statement-breakpoint
ALTER TABLE "gathering_response_submission_answer" ADD CONSTRAINT "gathering_submission_answer_field_fk" FOREIGN KEY ("config_id","field_id") REFERENCES "gathering_field"("config_id","id");--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_config_fk" FOREIGN KEY ("conversation_id","config_id") REFERENCES "conversation"("id","gathering_config_id");--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_target_fk" FOREIGN KEY ("config_id","response_id") REFERENCES "gathering_response"("config_id","id");--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_base_fk" FOREIGN KEY ("response_id","base_content_id") REFERENCES "gathering_response_content"("response_id","id");--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_published_fk" FOREIGN KEY ("response_id","published_content_id") REFERENCES "gathering_response_content"("response_id","id");--> statement-breakpoint
ALTER TABLE "guest_sign_in" ADD CONSTRAINT "guest_sign_in_did_write_device_did_write_fkey" FOREIGN KEY ("did_write") REFERENCES "device"("did_write");--> statement-breakpoint
ALTER TABLE "guest_sign_in" ADD CONSTRAINT "guest_sign_in_guest_user_id_user_id_fkey" FOREIGN KEY ("guest_user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "guest_sign_in" ADD CONSTRAINT "guest_sign_in_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "mapping_setup_save" ADD CONSTRAINT "mapping_setup_save_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "mapping_setup_save" ADD CONSTRAINT "mapping_setup_save_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_uploaded_by_user_id_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_m4TB81fWfGiV_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id");--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_DiwK6inFlMLP_fkey" FOREIGN KEY ("opinion_submission_id") REFERENCES "opinion_submission"("id");--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_n2XgFpXo987R_fkey" FOREIGN KEY ("prioritization_item_submission_id") REFERENCES "prioritization_item_submission"("id");--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_TVfmh657b0Av_fkey" FOREIGN KEY ("gathering_response_submission_id") REFERENCES "gathering_response_submission"("id");--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_JzE4uERAP5jh_fkey" FOREIGN KEY ("opinion_content_id") REFERENCES "opinion_content"("id");--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_GU4xpx6UO8Bl_fkey" FOREIGN KEY ("ranking_item_content_id") REFERENCES "ranking_item_content"("id");--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_izb3GFNfdbgt_fkey" FOREIGN KEY ("gathering_response_content_id") REFERENCES "gathering_response_content"("id");--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_polis_fk" FOREIGN KEY ("conversation_id","polis_config_id") REFERENCES "conversation"("id","polis_config_id");--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_target_fk" FOREIGN KEY ("opinion_id","conversation_id") REFERENCES "opinion"("id","conversation_id");--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_base_fk" FOREIGN KEY ("base_content_id","opinion_id") REFERENCES "opinion_content"("id","opinion_id");--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_published_fk" FOREIGN KEY ("published_content_id","opinion_id") REFERENCES "opinion_content"("id","opinion_id");--> statement-breakpoint
ALTER TABLE "organization_handle" ADD CONSTRAINT "organization_handle_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");--> statement-breakpoint
ALTER TABLE "organization_invitation_email_attempt" ADD CONSTRAINT "organization_invitation_email_attempt_HuaFikXON2fi_fkey" FOREIGN KEY ("invitation_id") REFERENCES "organization_invitation"("id");--> statement-breakpoint
ALTER TABLE "organization_invitation_email_feedback" ADD CONSTRAINT "organization_invitation_email_feedback_RAmbA7K0c23j_fkey" FOREIGN KEY ("attempt_id") REFERENCES "organization_invitation_email_attempt"("id");--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_tlk8ZNldsHQU_fkey" FOREIGN KEY ("inviting_ownership_id") REFERENCES "project_organization_ownership"("id");--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_VbEKelAwyrNv_fkey" FOREIGN KEY ("accepted_ownership_id") REFERENCES "project_organization_ownership"("id");--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_resolved_by_user_id_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "organization_localization" ADD CONSTRAINT "organization_localization_VOANdA5M2ChF_fkey" FOREIGN KEY ("logo_media_asset_id") REFERENCES "media_asset"("id");--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_logo_media_asset_id_media_asset_id_fkey" FOREIGN KEY ("logo_media_asset_id") REFERENCES "media_asset"("id");--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_cover_media_asset_id_media_asset_id_fkey" FOREIGN KEY ("cover_media_asset_id") REFERENCES "media_asset"("id");--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_config_fk" FOREIGN KEY ("conversation_id","ranking_config_id") REFERENCES "conversation"("id","ranking_config_id");--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_target_fk" FOREIGN KEY ("ranking_item_id","conversation_id") REFERENCES "ranking_item"("id","conversation_id");--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_base_fk" FOREIGN KEY ("base_content_id","ranking_item_id") REFERENCES "ranking_item_content"("id","ranking_item_id");--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_published_fk" FOREIGN KEY ("published_content_id","ranking_item_id") REFERENCES "ranking_item_content"("id","ranking_item_id");--> statement-breakpoint
ALTER TABLE "project_content" ADD CONSTRAINT "project_content_banner_media_asset_id_media_asset_id_fkey" FOREIGN KEY ("banner_media_asset_id") REFERENCES "media_asset"("id");--> statement-breakpoint
ALTER TABLE "project_conversation_order" ADD CONSTRAINT "project_conversation_order_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "project_conversation_position" ADD CONSTRAINT "project_conversation_position_0Yt52xocn6i3_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "project_conversation_position" ADD CONSTRAINT "project_conversation_position_rmJW5PZN6mNA_fkey" FOREIGN KEY ("project_id") REFERENCES "project_conversation_order"("project_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "project_external_organization" ADD CONSTRAINT "project_external_organization_uceF6fgB8MNN_fkey" FOREIGN KEY ("logo_media_asset_id") REFERENCES "media_asset"("id");--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_xIhIkfEl79oG_fkey" FOREIGN KEY ("inviting_organization_id") REFERENCES "organization"("id");--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_b70QoQaPOz2R_fkey" FOREIGN KEY ("target_organization_id") REFERENCES "organization"("id");--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_resolved_by_user_id_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_TOTotXV4FFVT_fkey" FOREIGN KEY ("accepted_ownership_id") REFERENCES "project_organization_ownership"("id");--> statement-breakpoint
ALTER TABLE "project_public_slug" ADD CONSTRAINT "project_public_slug_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "signup_outcome" ADD CONSTRAINT "signup_outcome_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "signup_outcome" ADD CONSTRAINT "signup_outcome_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");--> statement-breakpoint
ALTER TABLE "signup_outcome" ADD CONSTRAINT "signup_outcome_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "conversation_draft" ADD CONSTRAINT "conversation_draft_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$');--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" ADD CONSTRAINT "email_update_attempt_destination_check" CHECK (((((("email_credential_id" is not null)) and (("email_snapshot" is not null)))) or (((("email_credential_id" is null)) and (("email_snapshot" is null)) and (("finished_at" is not null))))));--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ADD CONSTRAINT "email_update_recipient_destination_check" CHECK (((((("user_id" is not null)) and (("materialized_email_credential_id" is not null)) and (("materialized_email_snapshot" is not null)) and (("display_language" is not null)))) or (((("user_id" is null)) and (("materialized_email_credential_id" is null)) and (("materialized_email_snapshot" is null)) and (("display_language" is null)) and ("status" in ('provider_accepted', 'skipped', 'permanent_failed', 'unknown'))))));--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$');--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_complaint_suppression" ADD CONSTRAINT "conversation_email_update_complaint_user_check" CHECK ("user_purged" = (("user_id" is null)));--> statement-breakpoint
ALTER TABLE "conversation_export_artifact" ADD CONSTRAINT "conversation_export_artifact_detached_check" CHECK ((("subject_purged" = false) or (((("subject_user_id" is null)) and (("s3_key" is null)) and ("status" in ('completed', 'failed'))))));--> statement-breakpoint
ALTER TABLE "conversation_export_request" ADD CONSTRAINT "conversation_export_request_requester_check" CHECK (((("user_id" is not null)) or (((("deleted_at" is not null)) and ("status" <> 'processing')))));--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_community_results_visibility_check" CHECK ("community_results_visibility" in ('everyone', 'while_closed', 'facilitators_only'));--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_qv_community_results_visibility_check" CHECK (((("prioritization_type" is null)) or ("prioritization_type" <> 'qv') or ("community_results_visibility" <> 'everyone')));--> statement-breakpoint
ALTER TABLE "event_ticket" ADD CONSTRAINT "event_ticket_account_check" CHECK (((("user_id" is not null)) or ("is_deleted" = true)));--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$');--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_purpose_check" CHECK (((((("inviting_ownership_id" is null)) and (("role" is not null)) and (("resolved_by_user_id" is null)))) or (((("inviting_ownership_id" is not null)) and (("role" is null)) and ("recipient_purged" = false)))));--> statement-breakpoint
ALTER TABLE "organization_membership" ADD CONSTRAINT "organization_membership_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$');--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$');--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_provisioning_origin_check" CHECK ((("auto_provisioned_user_purged" = false) or (("auto_provisioned_for_user_id" is null))));--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ADD CONSTRAINT "project_organization_attribution_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$');--> statement-breakpoint
ALTER TABLE "project_survey_question_identity" ADD CONSTRAINT "project_survey_question_slug_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{8}$');--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$');--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_account_deletion_check" CHECK (((((("deletion_requested_at" is null)) and (("purge_started_at" is null)))) or (((("deletion_reason" is not null)) and ("deletion_reason" = 'account_deletion') and (("deletion_requested_at" is not null)) and (isfinite("deletion_requested_at")) and (((("purge_started_at" is null)) or (((isfinite("purge_started_at")) and ("purge_started_at" >= "deletion_requested_at")))))))));--> statement-breakpoint
ALTER TABLE "conversation_email_update_scope_safety_block" DROP CONSTRAINT "conversation_email_update_safety_target_check", ADD CONSTRAINT "conversation_email_update_safety_target_check" CHECK (((num_nonnulls("organization_id", "project_id", "conversation_id", "facilitator_user_id") + "facilitator_purged"::integer = 1) and ((((("target_kind" = 'organization') and (("organization_id" is not null)))) or ((("target_kind" = 'project') and (("project_id" is not null)))) or ((("target_kind" = 'conversation') and (("conversation_id" is not null)))) or ((("target_kind" = 'facilitator') and (((("facilitator_user_id" is not null)) or ("facilitator_purged" = true)))))))));--> statement-breakpoint
ALTER TABLE "mapping_generation" DROP CONSTRAINT "mapping_generation_failure_check", ADD CONSTRAINT "mapping_generation_failure_check" CHECK ("failure" in ('provider_unavailable', 'invalid_output', 'input_too_large', 'budget_exhausted', 'allowance_exceeded', 'platform_limit', 'provider_configuration', 'selection_unavailable'));--> statement-breakpoint
ALTER TABLE "organization_invitation" DROP CONSTRAINT "organization_invitation_state_check", ADD CONSTRAINT "organization_invitation_state_check" CHECK ((((("status" = 'pending') and ("recipient_purged" = false) and (("recipient_email" is not null)) and (("accepted_email_id" is null)) and (("accepted_membership_id" is null)) and (("accepted_ownership_id" is null)) and (("resolved_by_user_id" is null)))) or ((("status" = 'accepted') and (("recipient_email" is null)) and (("inviting_ownership_id" is null)) and (("accepted_ownership_id" is null)) and ("recipient_purged" = (("accepted_email_id" is null))) and ("recipient_purged" = (("accepted_membership_id" is null))))) or ((("status" = 'accepted') and (("inviting_ownership_id" is not null)) and (("accepted_ownership_id" is not null)) and ("inviting_ownership_id" <> "accepted_ownership_id") and (("recipient_email" is null)) and (("accepted_email_id" is null)) and (("accepted_membership_id" is null)))) or ((("status" in ('declined', 'revoked', 'expired')) and ("recipient_purged" = false) and (("accepted_ownership_id" is null)) and (("recipient_email" is null)) and (("accepted_email_id" is null)) and (("accepted_membership_id" is null))))));