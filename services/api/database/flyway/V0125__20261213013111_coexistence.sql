-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';

CREATE TYPE "contribution_submission_status" AS ENUM('pending', 'approved', 'rejected', 'withdrawn');
--> statement-breakpoint
CREATE TYPE "organization_invitation_email_feedback_kind" AS ENUM('accepted', 'rejected', 'bounce', 'complaint');
--> statement-breakpoint
CREATE TYPE "organization_invitation_email_suppression_reason" AS ENUM('bounce', 'complaint');
--> statement-breakpoint
CREATE TYPE "project_ownership_invitation_status" AS ENUM('pending', 'accepted', 'declined', 'revoked', 'expired');
--> statement-breakpoint
ALTER TYPE "notification_type_enum" ADD VALUE 'contribution_decision';
--> statement-breakpoint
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
ALTER TABLE "comparison_answer" ADD COLUMN "created_by_operation_id" uuid;
--> statement-breakpoint
ALTER TABLE "comparison_answer" ADD COLUMN "cancelled_by_operation_id" uuid;
--> statement-breakpoint
ALTER TABLE "comparison_item_moderation" ADD COLUMN "site_decision" boolean;
--> statement-breakpoint
ALTER TABLE "conversation_draft" ADD COLUMN "slug_id" varchar(7) DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=') NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt_conversation" ADD COLUMN "link_included" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_scope_safety_block" ADD COLUMN "facilitator_purged" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD COLUMN "slug_id" varchar(22);
--> statement-breakpoint
ALTER TABLE "conversation_email_update" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_complaint_suppression" ADD COLUMN "user_purged" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_export_artifact" ADD COLUMN "subject_purged" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "pre_moderation_enabled_override" boolean;
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "community_results_visibility" text;
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "default_closed_analysis_uses_live_inputs" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "closing_analysis_uses_live_inputs" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "logout_all_operation_id" uuid;
--> statement-breakpoint
ALTER TABLE "gathering_moderation" ADD COLUMN "site_decision" boolean;
--> statement-breakpoint
ALTER TABLE "opinion_moderation" ADD COLUMN "site_decision" boolean;
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "inviting_ownership_id" integer;
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "accepted_ownership_id" integer;
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "resolved_by_user_id" uuid;
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD COLUMN "recipient_purged" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_localization" ADD COLUMN "logo_media_asset_id" integer;
--> statement-breakpoint
ALTER TABLE "organization_localization" ADD COLUMN "inherit_default_logo" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_membership" ADD COLUMN "slug_id" varchar(22);
--> statement-breakpoint
ALTER TABLE "organization_membership" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "slug_id" varchar(22);
--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "auto_provisioned_user_purged" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "logo_media_asset_id" integer;
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "cover_media_asset_id" integer;
--> statement-breakpoint
ALTER TABLE "project_content" ADD COLUMN "banner_media_asset_id" integer;
--> statement-breakpoint
ALTER TABLE "project_external_organization" ADD COLUMN "logo_media_asset_id" integer;
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ADD COLUMN "slug_id" varchar(22);
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
--> statement-breakpoint
ALTER TABLE "project_survey_question_identity" ADD COLUMN "slug_id" varchar(8) DEFAULT left(rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '='), 8) NOT NULL;
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "slug_id" varchar(7);
--> statement-breakpoint
ALTER TABLE "project" ALTER COLUMN "slug_id" SET DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=');
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "pre_moderation_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "qv_input_snapshot" ADD COLUMN "survey_report" jsonb;
--> statement-breakpoint
DROP INDEX "gathering_response_author_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_author_unique" ON "gathering_response" ("conversation_id","author_id") WHERE (("is_seed" = false) and (("deleted_at" is null)));
--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitation_pending_unique" ON "organization_invitation" ("organization_id","recipient_email") WHERE (("status" = 'pending') and (("inviting_ownership_id" is null)));
--> statement-breakpoint
ALTER TABLE "project_survey_question_identity" ADD CONSTRAINT "project_survey_question_project_slug_key" UNIQUE("project_id","slug_id");
--> statement-breakpoint
ALTER TABLE "conversation_draft" ADD CONSTRAINT "conversation_draft_slug_id_key" UNIQUE("slug_id");
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_slug_id_key" UNIQUE("slug_id");
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_accepted_ownership_id_key" UNIQUE("accepted_ownership_id");
--> statement-breakpoint
CREATE INDEX "abuse_evidence_asset" ON "abuse_report_evidence" ("media_asset_id") WHERE ("released_at" is null);
--> statement-breakpoint
CREATE INDEX "abuse_report_request_report_created_idx" ON "abuse_report_request" ("report_id","created_at");
--> statement-breakpoint
CREATE INDEX "abuse_report_reporter" ON "abuse_report" ("reporter_user_id","id");
--> statement-breakpoint
CREATE INDEX "abuse_report_opinion" ON "abuse_report" ("opinion_id");
--> statement-breakpoint
CREATE INDEX "abuse_report_response" ON "abuse_report" ("response_id");
--> statement-breakpoint
CREATE INDEX "abuse_report_item" ON "abuse_report" ("item_id");
--> statement-breakpoint
CREATE INDEX "account_deletion_receipt_expiry_idx" ON "account_deletion_receipt" ("expires_at");
--> statement-breakpoint
CREATE INDEX "account_purge_due_idx" ON "account_purge_task" ("next_attempt_at","user_id") WHERE ("lease_token" is null);
--> statement-breakpoint
CREATE INDEX "account_purge_expired_lease_idx" ON "account_purge_task" ("lease_expires_at","user_id") WHERE ("lease_token" is not null);
--> statement-breakpoint
CREATE INDEX "facilitator_report_decision" ON "facilitator_report_review" ("decision_slug_id");
--> statement-breakpoint
CREATE INDEX "gathering_response_submission_queue_idx" ON "gathering_response_submission" ("conversation_id","status","id");
--> statement-breakpoint
CREATE INDEX "gathering_response_submission_receipt_idx" ON "gathering_response_submission" ("author_id","conversation_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_submission_published_unique" ON "gathering_response_submission" ("published_content_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_submission_pending_edit_unique" ON "gathering_response_submission" ("response_id") WHERE (("status" = 'pending') and (("response_id" is not null)));
--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_submission_pending_author_unique" ON "gathering_response_submission" ("conversation_id","author_id") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "media_asset_pending_cleanup_idx" ON "media_asset" ("expires_at") WHERE ("deleted_at" is null);
--> statement-breakpoint
CREATE INDEX "opinion_submission_queue_idx" ON "opinion_submission" ("conversation_id","status","id");
--> statement-breakpoint
CREATE INDEX "opinion_submission_receipt_idx" ON "opinion_submission" ("author_id","conversation_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "opinion_submission_published_unique" ON "opinion_submission" ("published_content_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "opinion_submission_pending_edit_unique" ON "opinion_submission" ("opinion_id") WHERE (("status" = 'pending') and (("opinion_id" is not null)));
--> statement-breakpoint
CREATE UNIQUE INDEX "organization_one_current_handle" ON "organization_handle" ("organization_id") WHERE "is_current" = true;
--> statement-breakpoint
CREATE INDEX "org_invitation_email_attempt_retention_idx" ON "organization_invitation_email_attempt" ("created_at","id") WHERE ("recipient_digest" is not null);
--> statement-breakpoint
CREATE INDEX "org_invitation_email_feedback_pending_idx" ON "organization_invitation_email_feedback" ("created_at","message_id") WHERE ("processed_at" is null);
--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitation_ownership_pending_unique" ON "organization_invitation" ("inviting_ownership_id","recipient_email") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "organization_invitation_expiry_idx" ON "organization_invitation" ("expires_at","id") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "prioritization_item_submission_queue_idx" ON "prioritization_item_submission" ("conversation_id","status","id");
--> statement-breakpoint
CREATE INDEX "prioritization_item_submission_receipt_idx" ON "prioritization_item_submission" ("author_id","conversation_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "prioritization_item_submission_published_unique" ON "prioritization_item_submission" ("published_content_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "prioritization_item_submission_pending_edit_unique" ON "prioritization_item_submission" ("ranking_item_id") WHERE (("status" = 'pending') and (("ranking_item_id" is not null)));
--> statement-breakpoint
CREATE INDEX "project_conversation_position_idx" ON "project_conversation_position" ("project_id","position") WHERE ("position" is not null);
--> statement-breakpoint
CREATE UNIQUE INDEX "project_ownership_invite_pending_unique" ON "project_ownership_invitation" ("project_id","target_organization_id") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "project_ownership_invite_target_pending_idx" ON "project_ownership_invitation" ("target_organization_id","created_at") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "project_ownership_invite_project_source_idx" ON "project_ownership_invitation" ("project_id","inviting_organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "project_public_slug_one_current_per_project" ON "project_public_slug" ("project_id") WHERE "is_current" = true;
