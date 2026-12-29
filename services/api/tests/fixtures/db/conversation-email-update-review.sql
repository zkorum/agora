-- WARNING: GENERATED FROM services/shared-backend/src/schema.ts. DO NOT EDIT.
-- Regenerate with: make sync-api-test-db-fixtures

CREATE TYPE "conversation_email_update_delivery_status" AS ENUM('preparing', 'queued', 'sending', 'stopping', 'stopped', 'completed', 'completed_with_failures', 'failed');

CREATE TYPE "conversation_email_update_email_suppression_reason" AS ENUM('permanent_bounce', 'complaint');

CREATE TYPE "conversation_email_update_error_category" AS ENUM('retryable', 'permanent', 'ambiguous');

CREATE TYPE "conversation_email_update_failure_reason" AS ENUM('materialization_failed', 'no_eligible_participants', 'required_owner_copy_not_accepted', 'no_participant_provider_accepted');

CREATE TYPE "conversation_email_update_participant_preference_scope" AS ENUM('project', 'conversation');

CREATE TYPE "conversation_email_update_preference_source" AS ENUM('onboarding', 'menu', 'settings', 'unsubscribe', 'support');

CREATE TYPE "conversation_email_update_recipient_kind" AS ENUM('participant', 'conversation_owner_copy');

CREATE TYPE "conversation_email_update_recipient_status" AS ENUM('pending', 'claimed', 'attempting', 'retry_wait', 'provider_accepted', 'skipped', 'permanent_failed', 'unknown');

CREATE TYPE "conversation_email_update_safety_reason" AS ENUM('legal', 'abuse');

CREATE TYPE "conversation_email_update_safety_target_kind" AS ENUM('organization', 'project', 'conversation', 'facilitator');

CREATE TYPE "conversation_email_update_scope_kind" AS ENUM('listed_project', 'no_project');

CREATE TYPE "conversation_email_update_skip_reason" AS ENUM('global_pause', 'project_preference_disabled', 'conversation_preference_disabled', 'frequency_capped', 'account_ineligible', 'email_credential_changed', 'user_complaint_suppressed', 'email_suppressed', 'scope_safety_blocked', 'delivery_stopped');

CREATE TYPE "conversation_email_update_stop_reason" AS ENUM('global_kill_switch', 'legal_or_abuse_block');

CREATE TYPE "conversation_email_update_test_attempt_status" AS ENUM('pending', 'claimed', 'attempting', 'provider_accepted', 'retryable_rejected', 'permanent_rejected', 'unknown');

CREATE TYPE "conversation_language_settings_source" AS ENUM('conversation_override', 'project_inherited');

CREATE TYPE "conversation_type" AS ENUM('gathering', 'polis', 'prioritizing');

CREATE TYPE "directory_visibility" AS ENUM('listed', 'unlisted');

CREATE TYPE "display_language_code" AS ENUM('en', 'es', 'fr', 'zh-Hant', 'zh-Hans', 'ja', 'ar', 'fa', 'he', 'ky', 'ru', 'de', 'hi');

CREATE TYPE "email_reachability" AS ENUM('safe', 'risky', 'invalid', 'unknown');

CREATE TYPE "email_type" AS ENUM('primary', 'backup', 'secondary', 'other');

CREATE TYPE "event_slug" AS ENUM('devconnect-2025');

CREATE TYPE "language_detection_provider" AS ENUM('lingua', 'google_translate');

CREATE TYPE "moderation_reason_enum" AS ENUM('misleading', 'antisocial', 'illegal', 'doxing', 'sexual', 'spam', 'off_topic', 'other');

CREATE TYPE "opinion_moderation_action" AS ENUM('move', 'hide');

CREATE TYPE "organization_membership_all_project_capability_enum" AS ENUM('project_update', 'project_delete', 'project_manage_owner_organizations', 'conversation_create', 'conversation_edit', 'conversation_delete', 'conversation_view_private_results', 'conversation_export_owner_data', 'conversation_moderate', 'conversation_manage_integrations', 'conversation_email_update');

CREATE TYPE "organization_role" AS ENUM('admin', 'manager', 'moderator');

CREATE TYPE "participation_mode" AS ENUM('account_required', 'strong_verification', 'email_verification', 'guest');

CREATE TYPE "polis_voting_presentation" AS ENUM('list', 'one_at_a_time');

CREATE TYPE "premium_feature" AS ENUM('survey', 'event_ticket', 'analysis_variants', 'dynamic_translation', 'conversation_email_update');

CREATE TYPE "project_banner_gradient" AS ENUM('sky', 'mint', 'lilac', 'peach', 'rose', 'sunshine');

CREATE TYPE "project_content_translation_source_kind" AS ENUM('manual', 'machine');

CREATE TYPE "project_organization_attribution_role" AS ENUM('project_owner', 'sponsor', 'partner');

CREATE TYPE "spoken_language_code" AS ENUM('af', 'ak', 'am', 'ar', 'as', 'ay', 'az', 'be', 'bg', 'bho', 'bm', 'bn', 'bs', 'ca', 'ceb', 'ckb', 'co', 'cs', 'cy', 'da', 'de', 'doi', 'dv', 'ee', 'el', 'en', 'eo', 'es', 'et', 'eu', 'fa', 'fi', 'fil', 'fr', 'fy', 'ga', 'gd', 'gl', 'gn', 'gom', 'gu', 'ha', 'haw', 'he', 'hi', 'hmn', 'hr', 'ht', 'hu', 'hy', 'id', 'ig', 'ilo', 'is', 'it', 'ja', 'jv', 'ka', 'kk', 'km', 'kn', 'ko', 'kri', 'ku', 'ky', 'la', 'lb', 'lg', 'ln', 'lo', 'lt', 'lus', 'lv', 'mai', 'mg', 'mi', 'mk', 'ml', 'mn', 'mni-Mtei', 'mr', 'ms', 'mt', 'my', 'nb', 'ne', 'nl', 'nn', 'no', 'nso', 'ny', 'om', 'or', 'pa', 'pl', 'ps', 'pt', 'qu', 'ro', 'ru', 'rw', 'sa', 'sd', 'si', 'sk', 'sl', 'sm', 'sn', 'so', 'sq', 'sr', 'st', 'su', 'sv', 'sw', 'ta', 'te', 'tg', 'th', 'ti', 'tk', 'tn', 'tr', 'ts', 'tt', 'ug', 'uk', 'ur', 'uz', 'vi', 'xh', 'yi', 'yo', 'zh-Hans', 'zh-Hant', 'zu');

CREATE TYPE "vote_enum_all" AS ENUM('agree', 'disagree', 'pass');

CREATE TABLE "comparison_answer" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "comparison_answer_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"comparison_response_id" integer NOT NULL,
	"position" integer NOT NULL,
	"best_slug_id" varchar(8) NOT NULL,
	"worst_slug_id" varchar(8) NOT NULL,
	"candidate_set" text[] NOT NULL,
	"created_by_operation_id" uuid,
	"cancelled_by_operation_id" uuid,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "comparison_answer_position_check" CHECK ("position" >= 0),
	CONSTRAINT "comparison_answer_distinct_choices_check" CHECK ("best_slug_id" <> "worst_slug_id"),
	CONSTRAINT "comparison_answer_candidates_check" CHECK (((cardinality("candidate_set") BETWEEN 2 AND 4) and ("candidate_set" @> ARRAY["best_slug_id"::text, "worst_slug_id"::text])))
);

CREATE TABLE "comparison_response" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "comparison_response_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"participant_id" uuid,
	"conversation_id" integer NOT NULL,
	"ranking" jsonb,
	"comparisons" jsonb NOT NULL,
	"detached_at" timestamp(3),
	"is_complete" boolean DEFAULT false NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "comparison_response_participant_id_conversation_id_unique" UNIQUE("participant_id","conversation_id"),
	CONSTRAINT "comparison_response_account_binding_check" CHECK (((((("participant_id" is not null)) and (("detached_at" is null)))) or (((("participant_id" is null)) and (("detached_at" is not null))))))
);

CREATE TABLE "conversation_content" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_content_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"conversation_id" integer NOT NULL,
	"title" varchar(150) NOT NULL,
	"body" text,
	"body_plain_text" text,
	"source_language_code" "spoken_language_code",
	"source_raw_language_code" varchar(35),
	"source_language_provider" "language_detection_provider",
	"source_language_confidence" real,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_content_source_metadata_check" CHECK ((("source_language_provider" IS NULL AND "source_raw_language_code" IS NULL) OR ("source_language_provider" IS NOT NULL AND "source_raw_language_code" IS NOT NULL)))
);

CREATE TABLE "conversation_content_translation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_content_translation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"conversation_content_id" integer NOT NULL,
	"display_language_code" "display_language_code" NOT NULL,
	"translated_title" text NOT NULL,
	"translated_body" text,
	"translated_body_plain_text" text,
	"source_language_code" "spoken_language_code",
	"source_raw_language_code" varchar(35),
	"source_language_provider" "language_detection_provider",
	"source_language_confidence" real,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_content_translation_unique" UNIQUE("conversation_content_id","display_language_code"),
	CONSTRAINT "conversation_content_translation_source_metadata_check" CHECK ((("source_language_provider" IS NULL AND "source_raw_language_code" IS NULL) OR ("source_language_provider" IS NOT NULL AND "source_raw_language_code" IS NOT NULL))),
	CONSTRAINT "conversation_content_translation_body_plain_text_pair_check" CHECK ((("translated_body" IS NULL AND "translated_body_plain_text" IS NULL) OR ("translated_body" IS NOT NULL AND "translated_body_plain_text" IS NOT NULL)))
);

CREATE TABLE "conversation_email_update_conversation" (
	"update_id" integer,
	"project_id" integer NOT NULL,
	"conversation_id" integer,
	"conversation_title_snapshot" varchar(150) NOT NULL,
	"conversation_url_snapshot" text,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_email_update_conversation_pkey" PRIMARY KEY("update_id","conversation_id")
);

CREATE TABLE "conversation_email_update_delivery" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_email_update_delivery_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"update_id" integer NOT NULL UNIQUE,
	"project_id" integer NOT NULL,
	"accepted_test_attempt_id" integer NOT NULL UNIQUE,
	"accepted_by_user_id" uuid,
	"status" "conversation_email_update_delivery_status" NOT NULL,
	"participant_preference_scope" "conversation_email_update_participant_preference_scope" NOT NULL,
	"failure_reason" "conversation_email_update_failure_reason",
	"stop_reason" "conversation_email_update_stop_reason",
	"audience_cutoff_at" timestamp(0) NOT NULL,
	"displayed_participant_estimate" integer NOT NULL,
	"acceptance_participant_estimate" integer NOT NULL,
	"materialized_participant_count" integer DEFAULT 0 NOT NULL,
	"required_owner_copy_count" integer NOT NULL,
	"frequency_capped_count" integer DEFAULT 0 NOT NULL,
	"ineligible_count" integer DEFAULT 0 NOT NULL,
	"materialization_cursor_user_id" uuid,
	"materialization_attempt_count" integer DEFAULT 0 NOT NULL,
	"materialization_last_error" text,
	"dispatch_turn_at" timestamp(0),
	"accepted_at" timestamp(0) NOT NULL,
	"materialized_at" timestamp(0),
	"sending_started_at" timestamp(0),
	"stopping_at" timestamp(0),
	"completed_at" timestamp(0),
	"failed_at" timestamp(0),
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_email_update_delivery_id_update_unique" UNIQUE("id","update_id"),
	CONSTRAINT "conversation_email_update_delivery_counts_check" CHECK ("displayed_participant_estimate" >= 0 AND "acceptance_participant_estimate" >= 0 AND "materialized_participant_count" >= 0 AND "required_owner_copy_count" > 0 AND "frequency_capped_count" >= 0 AND "ineligible_count" >= 0 AND "materialization_attempt_count" BETWEEN 0 AND 5),
	CONSTRAINT "conversation_email_update_delivery_failure_reason_check" CHECK (("status" = 'failed') = ("failure_reason" IS NOT NULL)),
	CONSTRAINT "conversation_email_update_delivery_stop_reason_check" CHECK (("status" IN ('stopping', 'stopped')) = ("stop_reason" IS NOT NULL)),
	CONSTRAINT "conversation_email_update_delivery_timestamps_check" CHECK ((("status" = 'preparing' AND "materialized_at" IS NULL AND "sending_started_at" IS NULL AND "stopping_at" IS NULL AND "completed_at" IS NULL AND "failed_at" IS NULL) OR ("status" = 'queued' AND "materialized_at" IS NOT NULL AND "sending_started_at" IS NULL AND "stopping_at" IS NULL AND "completed_at" IS NULL AND "failed_at" IS NULL) OR ("status" = 'sending' AND "materialized_at" IS NOT NULL AND "sending_started_at" IS NOT NULL AND "stopping_at" IS NULL AND "completed_at" IS NULL AND "failed_at" IS NULL) OR ("status" = 'stopping' AND "stopping_at" IS NOT NULL AND "completed_at" IS NULL AND "failed_at" IS NULL) OR ("status" = 'stopped' AND "stopping_at" IS NOT NULL AND "completed_at" IS NOT NULL AND "failed_at" IS NULL) OR ("status" IN ('completed', 'completed_with_failures') AND "materialized_at" IS NOT NULL AND "completed_at" IS NOT NULL AND "stopping_at" IS NULL AND "failed_at" IS NULL) OR ("status" = 'failed' AND "failed_at" IS NOT NULL AND "completed_at" IS NULL)))
);

CREATE TABLE "conversation_email_update_email_suppression" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_email_update_email_suppression_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"canonical_email" varchar(254) NOT NULL,
	"email_credential_id" integer,
	"reason" "conversation_email_update_email_suppression_reason" NOT NULL,
	"source_sns_topic_arn" text NOT NULL,
	"source_sns_message_id" varchar(191) NOT NULL,
	"source_ses_message_id" text NOT NULL,
	"source_event_occurred_at" timestamp(0) NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"lifted_at" timestamp(0),
	"lifted_by_user_id" uuid,
	CONSTRAINT "conversation_email_update_email_suppression_source_unique" UNIQUE("source_sns_topic_arn","source_sns_message_id"),
	CONSTRAINT "conversation_email_update_email_suppression_canonical_check" CHECK ("canonical_email" = lower(btrim("canonical_email"))),
	CONSTRAINT "conversation_email_update_email_suppression_lift_audit_check" CHECK (((("lifted_by_user_id" is null)) or (("lifted_at" is not null))))
);

CREATE TABLE "conversation_email_update_recipient_conversation" (
	"recipient_id" bigint,
	"delivery_id" integer NOT NULL,
	"update_id" integer NOT NULL,
	"conversation_id" integer,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_email_update_recipient_conversation_pkey" PRIMARY KEY("recipient_id","conversation_id")
);

CREATE TABLE "conversation_email_update_recipient" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_email_update_recipient_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"delivery_id" integer NOT NULL,
	"user_id" uuid,
	"kind" "conversation_email_update_recipient_kind" NOT NULL,
	"status" "conversation_email_update_recipient_status" NOT NULL,
	"materialized_email_credential_id" integer,
	"materialized_email_snapshot" varchar(254),
	"display_language" "display_language_code",
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp(0),
	"lease_owner" varchar(100),
	"lease_token" uuid,
	"lease_expires_at" timestamp(0),
	"skip_reason" "conversation_email_update_skip_reason",
	"failure_code" varchar(100),
	"failure_details" text,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"claimed_at" timestamp(0),
	"attempting_at" timestamp(0),
	"provider_accepted_at" timestamp(0),
	"skipped_at" timestamp(0),
	"permanent_failed_at" timestamp(0),
	"unknown_at" timestamp(0),
	CONSTRAINT "conversation_email_update_recipient_delivery_user_unique" UNIQUE("delivery_id","user_id"),
	CONSTRAINT "conversation_email_update_recipient_delivery_id_unique" UNIQUE("delivery_id","id"),
	CONSTRAINT "conversation_email_update_recipient_credential_id_unique" UNIQUE("materialized_email_credential_id","id"),
	CONSTRAINT "email_update_recipient_destination_check" CHECK (((((("user_id" is not null)) and (("materialized_email_credential_id" is not null)) and (("materialized_email_snapshot" is not null)) and (("display_language" is not null)))) or (((("user_id" is null)) and (("materialized_email_credential_id" is null)) and (("materialized_email_snapshot" is null)) and (("display_language" is null)) and ("status" in ('provider_accepted', 'skipped', 'permanent_failed', 'unknown')))))),
	CONSTRAINT "conversation_email_update_recipient_attempt_count_check" CHECK ("attempt_count" BETWEEN 0 AND 3),
	CONSTRAINT "conversation_email_update_recipient_lease_check" CHECK ((("lease_owner" IS NULL AND "lease_token" IS NULL AND "lease_expires_at" IS NULL) OR ("lease_owner" IS NOT NULL AND "lease_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL))),
	CONSTRAINT "conversation_email_update_recipient_status_lease_check" CHECK ((("status" IN ('claimed', 'attempting') AND "lease_token" IS NOT NULL) OR ("status" NOT IN ('claimed', 'attempting') AND "lease_token" IS NULL))),
	CONSTRAINT "conversation_email_update_recipient_status_check" CHECK ((("status" = 'pending' AND "next_attempt_at" IS NULL) OR ("status" = 'claimed' AND "claimed_at" IS NOT NULL) OR ("status" = 'attempting' AND "claimed_at" IS NOT NULL AND "attempting_at" IS NOT NULL) OR ("status" = 'retry_wait' AND "next_attempt_at" IS NOT NULL) OR ("status" = 'provider_accepted' AND "provider_accepted_at" IS NOT NULL) OR ("status" = 'skipped' AND "skipped_at" IS NOT NULL AND "skip_reason" IS NOT NULL) OR ("status" = 'permanent_failed' AND "permanent_failed_at" IS NOT NULL) OR ("status" = 'unknown' AND "unknown_at" IS NOT NULL))),
	CONSTRAINT "conversation_email_update_recipient_skip_reason_check" CHECK (("status" = 'skipped') = ("skip_reason" IS NOT NULL)),
	CONSTRAINT "conversation_email_update_recipient_failure_check" CHECK ((("status" IN ('retry_wait', 'permanent_failed', 'unknown') AND "failure_code" IS NOT NULL AND length(btrim("failure_code")) > 0 AND "failure_details" IS NOT NULL AND length(btrim("failure_details")) > 0) OR ("status" NOT IN ('retry_wait', 'permanent_failed', 'unknown') AND "failure_code" IS NULL AND "failure_details" IS NULL))),
	CONSTRAINT "conversation_email_update_recipient_email_canonical_check" CHECK ("materialized_email_snapshot" = lower(btrim("materialized_email_snapshot")))
);

CREATE TABLE "conversation_email_update_scope_safety_block" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_email_update_scope_safety_block_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"target_kind" "conversation_email_update_safety_target_kind" NOT NULL,
	"organization_id" integer,
	"project_id" integer,
	"conversation_id" integer,
	"facilitator_user_id" uuid,
	"facilitator_purged" boolean DEFAULT false NOT NULL,
	"reason" "conversation_email_update_safety_reason" NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"lifted_at" timestamp(0),
	"lifted_by_user_id" uuid,
	CONSTRAINT "conversation_email_update_safety_target_check" CHECK (((num_nonnulls("organization_id", "project_id", "conversation_id", "facilitator_user_id") + "facilitator_purged"::integer = 1) and ((((("target_kind" = 'organization') and (("organization_id" is not null)))) or ((("target_kind" = 'project') and (("project_id" is not null)))) or ((("target_kind" = 'conversation') and (("conversation_id" is not null)))) or ((("target_kind" = 'facilitator') and (((("facilitator_user_id" is not null)) or ("facilitator_purged" = true))))))))),
	CONSTRAINT "conversation_email_update_safety_lift_audit_check" CHECK (((("lifted_by_user_id" is null)) or (("lifted_at" is not null))))
);

CREATE TABLE "conversation_email_update" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_email_update_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"slug_id" varchar(7) DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=') NOT NULL UNIQUE,
	"project_id" integer NOT NULL,
	"scope_kind" "conversation_email_update_scope_kind" NOT NULL,
	"created_by_user_id" uuid,
	"authorizing_organization_id" integer NOT NULL,
	"authorizing_premium_feature_id" integer,
	"project_title_snapshot" varchar(150) NOT NULL,
	"reply_to_name_snapshot" varchar(150) NOT NULL,
	"reply_to_email_snapshot" varchar(254) NOT NULL,
	"subject" varchar(140) NOT NULL,
	"body_html" text NOT NULL,
	"body_plain_text" text NOT NULL,
	"cancelled_at" timestamp(0),
	"review_expires_at" timestamp(0),
	"template_version" varchar(100),
	"participant_preference_scope_snapshot" "conversation_email_update_participant_preference_scope",
	"branding_snapshot" jsonb,
	"review_test_email_credential_id" integer,
	"review_test_email_snapshot" varchar(254),
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_email_update_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "conversation_email_update_short_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$'),
	CONSTRAINT "conversation_email_update_review_fields_check" CHECK (((((((("review_expires_at" is null)) and (("template_version" is null)) and (("participant_preference_scope_snapshot" is null)) and (("branding_snapshot" is null)))) or (((("review_expires_at" is not null)) and (("template_version" is not null)) and (("participant_preference_scope_snapshot" is not null)) and (("branding_snapshot" is not null)))))) and (((("cancelled_at" is null)) or (("review_expires_at" is not null)))) and (((((("review_expires_at" is null)) and (("review_test_email_credential_id" is null)) and (("review_test_email_snapshot" is null)))) or (((("review_expires_at" is not null)) and (((((("created_by_user_id" is not null)) and (("review_test_email_credential_id" is not null)) and (("review_test_email_snapshot" is not null)))) or (((("created_by_user_id" is null)) and (("review_test_email_credential_id" is null)) and (("review_test_email_snapshot" is null)))))))))))),
	CONSTRAINT "conversation_email_update_review_expiry_check" CHECK ("review_expires_at" IS NULL OR ("review_expires_at" = "created_at" + interval '24 hours' AND length(btrim("template_version")) > 0)),
	CONSTRAINT "conversation_email_update_review_scope_check" CHECK ("scope_kind" <> 'no_project' OR "participant_preference_scope_snapshot" IS NULL OR "participant_preference_scope_snapshot" = 'conversation'),
	CONSTRAINT "conversation_email_update_branding_check" CHECK ("branding_snapshot" IS NULL OR (jsonb_typeof("branding_snapshot") = 'object' AND "branding_snapshot" ?& array['name', 'palette'] AND jsonb_typeof("branding_snapshot"->'name') = 'string' AND length(btrim("branding_snapshot"->>'name')) BETWEEN 1 AND 500 AND jsonb_typeof("branding_snapshot"->'palette') = 'string' AND "branding_snapshot"->>'palette' IN ('blue', 'purple', 'green') AND (NOT "branding_snapshot" ? 'imageUrl' OR jsonb_typeof("branding_snapshot"->'imageUrl') = 'string') AND (NOT "branding_snapshot" ? 'bannerImageUrl' OR jsonb_typeof("branding_snapshot"->'bannerImageUrl') = 'string'))),
	CONSTRAINT "conversation_email_update_subject_check" CHECK (length(btrim("subject")) > 0),
	CONSTRAINT "conversation_email_update_body_html_check" CHECK (octet_length("body_html") > 0 AND octet_length("body_html") <= 16384),
	CONSTRAINT "conversation_email_update_body_plain_text_check" CHECK (length(btrim("body_plain_text")) > 0 AND length("body_plain_text") <= 10000),
	CONSTRAINT "conversation_email_update_reply_to_email_canonical_check" CHECK ("reply_to_email_snapshot" = lower(btrim("reply_to_email_snapshot"))),
	CONSTRAINT "conversation_email_update_review_test_email_canonical_check" CHECK ("review_test_email_snapshot" IS NULL OR (length(btrim("review_test_email_snapshot")) > 0 AND "review_test_email_snapshot" = lower(btrim("review_test_email_snapshot"))))
);

CREATE TABLE "conversation_email_update_test_attempt" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_email_update_test_attempt_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"update_id" integer NOT NULL,
	"requested_by_user_id" uuid,
	"destination_email_credential_id" integer,
	"destination_email_snapshot" varchar(254),
	"sender_purged_at" timestamp(3),
	"status" "conversation_email_update_test_attempt_status" NOT NULL,
	"lease_owner" varchar(100),
	"lease_token" uuid,
	"lease_expires_at" timestamp(0),
	"provider_message_id" text,
	"error_category" "conversation_email_update_error_category",
	"error_code" varchar(100),
	"error_details" text,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"authorized_at" timestamp(0),
	"finished_at" timestamp(0),
	CONSTRAINT "conversation_email_update_test_update_id_id_unique" UNIQUE("update_id","id"),
	CONSTRAINT "email_update_test_sender_provenance_check" CHECK (((((("sender_purged_at" is null)) and (("requested_by_user_id" is not null)) and (("destination_email_credential_id" is not null)) and (("destination_email_snapshot" is not null)))) or (((("sender_purged_at" is not null)) and (("requested_by_user_id" is null)) and (("destination_email_credential_id" is null)) and (("destination_email_snapshot" is null)) and ("status" not in ('pending', 'claimed', 'attempting')))))),
	CONSTRAINT "conversation_email_update_test_lease_check" CHECK ((("lease_owner" IS NULL AND "lease_token" IS NULL AND "lease_expires_at" IS NULL) OR ("lease_owner" IS NOT NULL AND "lease_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL))),
	CONSTRAINT "conversation_email_update_test_status_lease_check" CHECK ((("status" IN ('claimed', 'attempting') AND "lease_token" IS NOT NULL) OR ("status" NOT IN ('claimed', 'attempting') AND "lease_token" IS NULL))),
	CONSTRAINT "conversation_email_update_test_outcome_check" CHECK ((("status" IN ('pending', 'claimed') AND "authorized_at" IS NULL AND "finished_at" IS NULL AND "provider_message_id" IS NULL) OR ("status" = 'attempting' AND "authorized_at" IS NOT NULL AND "finished_at" IS NULL AND "provider_message_id" IS NULL) OR ("status" = 'provider_accepted' AND "authorized_at" IS NOT NULL AND "finished_at" IS NOT NULL AND "provider_message_id" IS NOT NULL) OR ("status" IN ('retryable_rejected', 'permanent_rejected', 'unknown') AND "authorized_at" IS NOT NULL AND "finished_at" IS NOT NULL))),
	CONSTRAINT "conversation_email_update_test_error_check" CHECK ((("status" IN ('retryable_rejected', 'permanent_rejected', 'unknown') AND "error_category" IS NOT NULL AND "error_code" IS NOT NULL AND length(btrim("error_code")) > 0 AND "error_details" IS NOT NULL AND length(btrim("error_details")) > 0) OR ("status" NOT IN ('retryable_rejected', 'permanent_rejected', 'unknown') AND "error_category" IS NULL AND "error_code" IS NULL AND "error_details" IS NULL))),
	CONSTRAINT "conversation_email_update_test_email_canonical_check" CHECK ("destination_email_snapshot" = lower(btrim("destination_email_snapshot")))
);

CREATE TABLE "conversation_email_update_user_complaint_suppression" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_email_update_user_complaint_suppression_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" uuid,
	"user_purged" boolean DEFAULT false NOT NULL,
	"source_sns_topic_arn" text NOT NULL,
	"source_sns_message_id" varchar(191) NOT NULL,
	"source_ses_message_id" text NOT NULL,
	"source_event_occurred_at" timestamp(0) NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"lifted_at" timestamp(0),
	"lifted_by_user_id" uuid,
	CONSTRAINT "conversation_email_update_user_complaint_source_unique" UNIQUE("source_sns_topic_arn","source_sns_message_id"),
	CONSTRAINT "conversation_email_update_complaint_user_check" CHECK ("user_purged" = (("user_id" is null))),
	CONSTRAINT "conversation_email_update_user_complaint_lift_audit_check" CHECK (((("lifted_by_user_id" is null)) or (("lifted_at" is not null))))
);

CREATE TABLE "conversation_email_update_user_conversation_preference" (
	"user_id" uuid,
	"conversation_id" integer,
	"enabled" boolean,
	"choice_at" timestamp(0) NOT NULL,
	"choice_source" "conversation_email_update_preference_source" NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_email_update_user_conversation_preference_pkey" PRIMARY KEY("user_id","conversation_id")
);

CREATE TABLE "conversation_email_update_user_global_setting" (
	"user_id" uuid PRIMARY KEY,
	"paused_at" timestamp(0),
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL
);

CREATE TABLE "conversation_email_update_user_project_preference" (
	"user_id" uuid,
	"project_id" integer,
	"enabled" boolean NOT NULL,
	"choice_at" timestamp(0) NOT NULL,
	"choice_source" "conversation_email_update_preference_source" NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_email_update_user_project_preference_pkey" PRIMARY KEY("user_id","project_id")
);

CREATE TABLE "conversation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(8) NOT NULL UNIQUE,
	"project_id" integer NOT NULL,
	"survey_revision_offset" integer DEFAULT 0 NOT NULL,
	"current_content_id" integer UNIQUE,
	"deleted_at" timestamp(3),
	"polis_config_id" integer UNIQUE,
	"ranking_config_id" integer UNIQUE,
	"credit_voting_config_id" integer UNIQUE,
	"gathering_config_id" integer UNIQUE,
	"prioritization_type" text,
	"dynamic_translation_enabled" boolean DEFAULT false NOT NULL,
	"pre_moderation_enabled_override" boolean,
	"conversation_email_update_enabled_override" boolean,
	"conversation_email_update_override_updated_at" timestamp(0),
	"conversation_email_update_override_updated_by_user_id" uuid,
	"language_settings_source" "conversation_language_settings_source" DEFAULT 'project_inherited'::"conversation_language_settings_source" NOT NULL,
	"is_indexed" boolean DEFAULT true NOT NULL,
	"share_when_closed" boolean DEFAULT true NOT NULL,
	"community_results_visibility" text,
	"participation_mode" "participation_mode" DEFAULT 'account_required'::"participation_mode" NOT NULL,
	"participation_mode_settings_source" text DEFAULT 'conversation_override' NOT NULL,
	"conversation_type" "conversation_type" DEFAULT 'polis'::"conversation_type" NOT NULL,
	"is_importing" boolean DEFAULT false NOT NULL,
	"is_closed" boolean DEFAULT false NOT NULL,
	"vote_buffer_epoch" uuid DEFAULT gen_random_uuid() NOT NULL,
	"vote_buffer_drained" boolean DEFAULT true NOT NULL,
	"closing_target_revision" bigint,
	"closed_finalized_at" timestamp(0),
	"is_edited" boolean DEFAULT false NOT NULL,
	"requires_event_ticket" "event_slug",
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"last_reacted_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "conversation_gathering_config_unique" UNIQUE("id","gathering_config_id"),
	CONSTRAINT "conversation_polis_config_unique" UNIQUE("id","polis_config_id"),
	CONSTRAINT "conversation_ranking_config_unique" UNIQUE("id","ranking_config_id"),
	CONSTRAINT "conversation_community_results_visibility_check" CHECK ("community_results_visibility" in ('everyone', 'while_closed', 'facilitators_only')),
	CONSTRAINT "conversation_qv_community_results_visibility_check" CHECK (((("prioritization_type" is null)) or ("prioritization_type" <> 'qv') or ("community_results_visibility" <> 'everyone'))),
	CONSTRAINT "conversation_participation_mode_settings_source_check" CHECK ("participation_mode_settings_source" in ('project_inherited', 'conversation_override')),
	CONSTRAINT "conversation_deletion_intent_check" CHECK (((("deleted_at" is null)) or (("current_content_id" is null)))),
	CONSTRAINT "conversation_closing_state_check" CHECK (("is_closed" OR ("closing_target_revision" IS NULL AND "closed_finalized_at" IS NULL)) AND ("closed_finalized_at" IS NULL OR "closing_target_revision" IS NOT NULL)),
	CONSTRAINT "conversation_subtype_config_check" CHECK ((((("conversation_type" = 'gathering') and (("gathering_config_id" is not null)) and (("polis_config_id" is null)) and (("ranking_config_id" is null)) and (("credit_voting_config_id" is null)) and (("prioritization_type" is null)))) or (((("gathering_config_id" is null)) and ((((("conversation_type" = 'polis') and (("polis_config_id" is not null)) and (("ranking_config_id" is null)) and (("credit_voting_config_id" is null)) and (("prioritization_type" is null)))) or ((("conversation_type" = 'prioritizing') and (("polis_config_id" is null)) and (("prioritization_type" is not null)) and ((((("prioritization_type" = 'comparisons') and (("ranking_config_id" is not null)) and (("credit_voting_config_id" is null)))) or ((("prioritization_type" = 'qv') and (("credit_voting_config_id" is not null)) and (("ranking_config_id" is null)))))))))))))),
	CONSTRAINT "conversation_email_update_override_audit_check" CHECK (((("conversation_email_update_override_updated_by_user_id" is null)) or (("conversation_email_update_override_updated_at" is not null))))
);

CREATE TABLE "email_preference_receipt" (
	"digest" varchar(64) PRIMARY KEY,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "email" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "email_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"email" varchar(254) NOT NULL,
	"type" "email_type" NOT NULL,
	"user_id" uuid NOT NULL,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"email_reachability" "email_reachability",
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "email_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "email_canonical_check" CHECK ("email" = lower(btrim("email")))
);

CREATE TABLE "gathering_response_content" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gathering_response_content_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"response_id" integer NOT NULL,
	"config_id" integer NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "gathering_content_response_id_unique" UNIQUE("response_id","id"),
	CONSTRAINT "gathering_content_config_id_unique" UNIQUE("config_id","id")
);

CREATE TABLE "gathering_response" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gathering_response_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(8) NOT NULL UNIQUE,
	"conversation_id" integer NOT NULL,
	"config_id" integer NOT NULL,
	"author_id" uuid,
	"current_content_id" integer,
	"baseline_content_id" integer,
	"source_conversation_id" integer,
	"source_response_content_id" integer,
	"source_conversation_slug_id" varchar(8),
	"source_conversation_type" text,
	"moderation" text,
	"account_hidden_at" timestamp(3),
	"deleted_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "gathering_response_config_id_unique" UNIQUE("config_id","id"),
	CONSTRAINT "gathering_response_author_check" CHECK (((("author_id" is not null)) or (("account_hidden_at" is not null)))),
	CONSTRAINT "gathering_response_deletion_check" CHECK (((("deleted_at" is null)) or (("current_content_id" is null)))),
	CONSTRAINT "gathering_response_moderation_check" CHECK (((("moderation" is null)) or ("moderation" in ('hide', 'move')))),
	CONSTRAINT "gathering_response_provenance_check" CHECK (((((("source_conversation_slug_id" is null)) and (("source_conversation_type" is null)) and (("baseline_content_id" is null)) and (("source_conversation_id" is null)) and (("source_response_content_id" is null)))) or (((("source_conversation_slug_id" is not null)) and (("source_conversation_type" is not null)) and ("source_conversation_type" = 'gathering') and (("baseline_content_id" is not null))))))
);

CREATE TABLE "media_asset" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "media_asset_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(22) NOT NULL UNIQUE,
	"uploaded_by_user_id" uuid,
	"uploader_purged" boolean DEFAULT false NOT NULL,
	"imported_from_legacy" boolean DEFAULT false NOT NULL,
	"display_variants" text[],
	"organization_id" integer,
	"project_id" integer,
	"expires_at" timestamp with time zone NOT NULL,
	"ready_at" timestamp with time zone,
	"attached_at" timestamp with time zone,
	"retired_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "media_asset_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "media_asset_uploader_check" CHECK ((((("imported_from_legacy" = false) and ("uploader_purged" = (("uploaded_by_user_id" is null))))) or ((("imported_from_legacy" = true) and (("uploaded_by_user_id" is null)) and ("uploader_purged" = false))))),
	CONSTRAINT "media_asset_scope_xor" CHECK (num_nonnulls("organization_id", "project_id") = 1)
);

CREATE TABLE "opinion_content" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "opinion_content_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"opinion_id" integer NOT NULL,
	"conversation_content_id" integer NOT NULL,
	"content" text NOT NULL,
	"is_edited" boolean DEFAULT false NOT NULL,
	"edited_by_user_id" uuid,
	"content_plain_text" text,
	"source_language_code" "spoken_language_code",
	"source_raw_language_code" varchar(35),
	"source_language_provider" "language_detection_provider",
	"source_language_confidence" real,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "opinion_content_id_opinion_unique" UNIQUE("id","opinion_id"),
	CONSTRAINT "opinion_content_edit_attribution_check" CHECK (((("edited_by_user_id" is null)) or ("is_edited" = true))),
	CONSTRAINT "opinion_content_content_byte_length_check" CHECK (octet_length("content") <= 16384),
	CONSTRAINT "opinion_content_source_metadata_check" CHECK ((("source_language_provider" IS NULL AND "source_raw_language_code" IS NULL) OR ("source_language_provider" IS NOT NULL AND "source_raw_language_code" IS NOT NULL)))
);

CREATE TABLE "opinion_moderation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "opinion_moderation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"opinion_id" integer NOT NULL,
	"author_id" uuid,
	"site_decision" boolean,
	"moderation_action" "opinion_moderation_action" NOT NULL,
	"moderation_reason" "moderation_reason_enum" NOT NULL,
	"moderation_explanation" varchar(1000),
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0)
);

CREATE TABLE "opinion" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "opinion_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(8) NOT NULL UNIQUE,
	"author_id" uuid,
	"conversation_id" integer NOT NULL,
	"current_content_id" integer,
	"deleted_at" timestamp(3),
	"account_hidden_at" timestamp(3),
	"account_hidden_content_retained" boolean DEFAULT false NOT NULL,
	"is_seed" boolean DEFAULT false NOT NULL,
	"num_agrees" integer DEFAULT 0 NOT NULL,
	"num_disagrees" integer DEFAULT 0 NOT NULL,
	"num_passes" integer DEFAULT 0 NOT NULL,
	"vote_notification_voter_high_water_mark" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"last_reacted_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "opinion_id_conversation_unique" UNIQUE("id","conversation_id"),
	CONSTRAINT "opinion_source_owner_check" CHECK (((("author_id" is not null)) or ("is_seed" = true) or (("deleted_at" is not null)) or (("account_hidden_at" is not null)))),
	CONSTRAINT "opinion_vote_notification_high_water_mark_check" CHECK ("vote_notification_voter_high_water_mark" >= 0),
	CONSTRAINT "opinion_deletion_intent_check" CHECK (((("deleted_at" is null)) or (("current_content_id" is null))))
);

CREATE TABLE "organization_localization" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "organization_localization_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"organization_id" integer NOT NULL,
	"language_code" "display_language_code" NOT NULL,
	"display_name" varchar(65) NOT NULL,
	"description" varchar(280) NOT NULL,
	"website_url" text,
	"image_path" text,
	"is_full_image_path" boolean DEFAULT false NOT NULL,
	"logo_media_asset_id" integer,
	"inherit_default_logo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "organization_localization_organization_language_unique" UNIQUE("organization_id","language_code")
);

CREATE TABLE "organization_membership_all_project_capability" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "organization_membership_all_project_capability_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"organization_membership_id" integer NOT NULL,
	"capability" "organization_membership_all_project_capability_enum" NOT NULL,
	"granted_by_user_id" uuid,
	"revoked_by_user_id" uuid,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "organization_membership_all_project_capability_revocation_check" CHECK (((("revoked_by_user_id" is null)) or (("deleted_at" is not null))))
);

CREATE TABLE "organization_membership" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "organization_membership_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL UNIQUE,
	"user_id" uuid NOT NULL,
	"organization_id" integer NOT NULL,
	"role" "organization_role" NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "organization_membership_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$')
);

CREATE TABLE "organization" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "organization_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(7) DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=') NOT NULL UNIQUE,
	"slug" varchar(65) NOT NULL,
	"display_name" varchar(65) NOT NULL,
	"default_language_code" "display_language_code" NOT NULL,
	"directory_visibility" "directory_visibility" NOT NULL,
	"auto_provisioned_for_user_id" uuid UNIQUE,
	"auto_provisioned_user_purged" boolean DEFAULT false NOT NULL,
	"image_path" text,
	"is_full_image_path" boolean NOT NULL,
	"logo_media_asset_id" integer,
	"cover_media_asset_id" integer,
	"website_url" text,
	"description" varchar(280),
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "organization_short_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$'),
	CONSTRAINT "organization_provisioning_origin_check" CHECK ((("auto_provisioned_user_purged" = false) or (("auto_provisioned_for_user_id" is null))))
);

CREATE TABLE "polis_conversation_config" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "polis_conversation_config_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"voting_presentation" "polis_voting_presentation" DEFAULT 'list'::"polis_voting_presentation" NOT NULL,
	"ai_labeling_enabled" boolean DEFAULT true NOT NULL,
	"allow_participant_statements" boolean DEFAULT true NOT NULL,
	"analysis_data_generation" integer DEFAULT 0 NOT NULL,
	"analysis_invalidation_generation" integer,
	"preferred_opinion_group_count" integer,
	"facilitator_preference_revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "polis_analysis_invalidation_generation_check" CHECK ((("analysis_invalidation_generation" >= 0) and ("analysis_invalidation_generation" <= "analysis_data_generation"))),
	CONSTRAINT "polis_conversation_config_preferred_opinion_group_count_check" CHECK ("preferred_opinion_group_count" IS NULL OR "preferred_opinion_group_count" >= 2),
	CONSTRAINT "polis_preferred_opinion_group_count_max_check" CHECK ("preferred_opinion_group_count" <= 6)
);

CREATE TABLE "premium_feature_entitlement" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "premium_feature_entitlement_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"organization_id" integer NOT NULL,
	"feature" "premium_feature" NOT NULL,
	"starts_at" timestamp(0) NOT NULL,
	"expires_at" timestamp(0),
	"revoked_at" timestamp(0),
	"admin_note" text,
	"created_by_user_id" uuid,
	"updated_by_user_id" uuid,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "premium_feature_entitlement_organization_id_id_unique" UNIQUE("organization_id","id")
);

CREATE TABLE "project_contact" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_contact_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_id" integer NOT NULL,
	"first_name" varchar(65),
	"last_name" varchar(65),
	"role_label" varchar(150),
	"email" text,
	"website_url" text,
	"image_path" text,
	"is_full_image_path" boolean DEFAULT false NOT NULL,
	"organization_id" integer,
	"external_organization_id" integer,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "project_contact_identity_or_email_check" CHECK (((((("email" is not null)) and ("email" ~ U&'[^\0009-\000d \00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'))) or (((("first_name" is not null)) and ("first_name" ~ U&'[^\0009-\000d \00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'))) or (((("last_name" is not null)) and ("last_name" ~ U&'[^\0009-\000d \00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'))) or (("organization_id" is not null)))),
	CONSTRAINT "project_contact_affiliation_source_check" CHECK (num_nonnulls("organization_id", "external_organization_id") <= 1),
	CONSTRAINT "project_contact_email_or_website_check" CHECK (((((("email" is not null)) and ("email" ~ U&'[^\0009-\000d \00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'))) or (((("website_url" is not null)) and ("website_url" ~ U&'[^\0009-\000d \00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]')))))
);

CREATE TABLE "project_content" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_content_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"project_id" integer NOT NULL,
	"title" varchar(150) NOT NULL,
	"subtitle" varchar(150),
	"body" text,
	"body_plain_text" text,
	"banner_path" text,
	"banner_gradient" "project_banner_gradient",
	"banner_media_asset_id" integer,
	"banner_is_full_path" boolean DEFAULT false NOT NULL,
	"source_language_code" "spoken_language_code",
	"source_raw_language_code" varchar(35),
	"source_language_provider" "language_detection_provider",
	"source_language_confidence" real,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "project_content_banner_gradient_excludes_image" CHECK (((("banner_gradient" is null)) or (((("banner_path" is null)) and (("banner_media_asset_id" is null)))))),
	CONSTRAINT "project_content_source_metadata_check" CHECK ((("source_language_provider" IS NULL AND "source_raw_language_code" IS NULL) OR ("source_language_provider" IS NOT NULL AND "source_raw_language_code" IS NOT NULL)))
);

CREATE TABLE "project_content_translation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_content_translation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_content_id" integer NOT NULL,
	"display_language_code" "display_language_code" NOT NULL,
	"translated_title" text NOT NULL,
	"translated_subtitle" text,
	"translated_body" text,
	"translated_body_plain_text" text,
	"source_kind" "project_content_translation_source_kind" DEFAULT 'machine'::"project_content_translation_source_kind" NOT NULL,
	"source_language_code" "spoken_language_code",
	"source_raw_language_code" varchar(35),
	"source_language_provider" "language_detection_provider",
	"source_language_confidence" real,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "project_content_translation_source_metadata_check" CHECK ((("source_language_provider" IS NULL AND "source_raw_language_code" IS NULL) OR ("source_language_provider" IS NOT NULL AND "source_raw_language_code" IS NOT NULL))),
	CONSTRAINT "project_content_translation_body_plain_text_pair_check" CHECK ((("translated_body" IS NULL AND "translated_body_plain_text" IS NULL) OR ("translated_body" IS NOT NULL AND "translated_body_plain_text" IS NOT NULL)))
);

CREATE TABLE "project_external_organization_localization" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_external_organization_localization_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"external_organization_id" integer NOT NULL,
	"language_code" "display_language_code" NOT NULL,
	"display_name" varchar(65) NOT NULL,
	"description" varchar(280) NOT NULL,
	"website_url" text,
	"image_path" text,
	"logo_media_asset_id" integer,
	"is_full_image_path" boolean DEFAULT false NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0)
);

CREATE TABLE "project_external_organization" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_external_organization_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_id" integer NOT NULL,
	"display_name" varchar(65) NOT NULL,
	"default_language_code" "display_language_code" NOT NULL,
	"description" varchar(280),
	"image_path" text,
	"is_full_image_path" boolean DEFAULT false NOT NULL,
	"logo_media_asset_id" integer,
	"website_url" text,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "project_external_organization_project_id_id_unique" UNIQUE("project_id","id")
);

CREATE TABLE "project_organization_attribution" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_organization_attribution_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL UNIQUE,
	"project_id" integer NOT NULL,
	"role" "project_organization_attribution_role" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"organization_id" integer,
	"external_organization_id" integer,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "project_organization_attribution_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "project_organization_attribution_source_xor_check" CHECK (num_nonnulls("organization_id", "external_organization_id") = 1)
);

CREATE TABLE "project_organization_ownership" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_organization_ownership_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_id" integer NOT NULL,
	"organization_id" integer NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0)
);

CREATE TABLE "project_public_slug" (
	"slug" varchar(65) PRIMARY KEY,
	"project_id" integer NOT NULL,
	"is_current" boolean NOT NULL,
	CONSTRAINT "project_public_slug_format" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

CREATE TABLE "project" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(7) DEFAULT rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=') NOT NULL UNIQUE,
	"slug" varchar(65) NOT NULL,
	"title" varchar(150) NOT NULL,
	"directory_visibility" "directory_visibility" NOT NULL,
	"auto_provisioned_for_organization_id" integer,
	"legacy_vue_default_for_organization_id" integer,
	"current_content_id" integer UNIQUE,
	"dynamic_translation_enabled" boolean DEFAULT false NOT NULL,
	"pre_moderation_enabled" boolean DEFAULT false NOT NULL,
	"conversation_email_update_default_enabled" boolean DEFAULT false NOT NULL,
	"participation_mode" "participation_mode" DEFAULT 'guest'::"participation_mode" NOT NULL,
	"conversation_email_update_default_updated_at" timestamp(0),
	"conversation_email_update_default_updated_by_user_id" uuid,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(0),
	CONSTRAINT "project_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$'),
	CONSTRAINT "project_vue_default_matches_origin" CHECK (((("legacy_vue_default_for_organization_id" is null)) or (((("auto_provisioned_for_organization_id" is not null)) and ("legacy_vue_default_for_organization_id" = "auto_provisioned_for_organization_id"))))),
	CONSTRAINT "project_email_update_default_audit_check" CHECK (((("conversation_email_update_default_updated_by_user_id" is null)) or (("conversation_email_update_default_updated_at" is not null))))
);

CREATE TABLE "credit_voting_config" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "credit_voting_config_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"credit_budget" integer DEFAULT 100 NOT NULL,
	"allow_opposition" boolean DEFAULT true NOT NULL,
	"item_count" integer DEFAULT 0 NOT NULL,
	"statement_set_revision" integer DEFAULT 0 NOT NULL,
	"statements_locked_at" timestamp(3),
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "credit_voting_fixed_budget_check" CHECK ("credit_budget" = 100),
	CONSTRAINT "credit_voting_statement_revision_check" CHECK ("statement_set_revision" >= 0),
	CONSTRAINT "credit_voting_item_count_check" CHECK ("item_count" >= 0)
);

CREATE TABLE "user_display_language" (
	"user_id" uuid PRIMARY KEY,
	"language_code" "display_language_code" NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL
);

CREATE TABLE "user" (
	"id" uuid PRIMARY KEY,
	"polis_participant_id" serial,
	"username" varchar(20) NOT NULL UNIQUE,
	"is_site_moderator" boolean DEFAULT false NOT NULL,
	"is_site_org_admin" boolean DEFAULT false NOT NULL,
	"is_imported" boolean DEFAULT false NOT NULL,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"contribution_revision" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp(0),
	"deletion_reason" text,
	"deletion_requested_at" timestamp(3),
	"purge_started_at" timestamp(3),
	"auth_restricted_at" timestamp(0),
	"auth_restriction_reason" text,
	"active_conversation_count" integer DEFAULT 0 NOT NULL,
	"total_conversation_count" integer DEFAULT 0 NOT NULL,
	"total_opinion_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "user_contribution_revision_check" CHECK ("contribution_revision" >= 0),
	CONSTRAINT "user_account_deletion_check" CHECK (((((("deletion_requested_at" is null)) and (("purge_started_at" is null)))) or (((("deletion_reason" is not null)) and ("deletion_reason" in ('account_deletion', 'guest_merge')) and (("deletion_requested_at" is not null)) and (isfinite("deletion_requested_at")) and (((("purge_started_at" is null)) or (((isfinite("purge_started_at")) and ("purge_started_at" >= "deletion_requested_at"))))))))),
	CONSTRAINT "user_auth_restriction_reason_check" CHECK (("auth_restricted_at" IS NULL) = ("auth_restriction_reason" IS NULL)),
	CONSTRAINT "user_deletion_reason_check" CHECK (((("deletion_reason" is null)) or ((("is_deleted" = true) and (("deleted_at" is not null)) and ("deletion_reason" in ('account_deletion', 'guest_merge'))))))
);

CREATE TABLE "vote_content" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "vote_content_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"vote_id" integer NOT NULL,
	"opinion_content_id" integer NOT NULL,
	"vote" "vote_enum_all" NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "vote_content_id_owner_unique" UNIQUE("id","vote_id")
);

CREATE TABLE "vote" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "vote_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"author_id" uuid NOT NULL,
	"participant_id" uuid,
	"opinion_id" integer NOT NULL,
	"polis_vote_id" integer,
	"buffer_epoch" uuid,
	"buffer_sequence" bigint DEFAULT 0 NOT NULL,
	"current_content_id" integer,
	"withdrawn_at" timestamp(3),
	"retired_at" timestamp(3),
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	"updated_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "vote_author_id_opinion_id_unique" UNIQUE("author_id","opinion_id"),
	CONSTRAINT "vote_participant_opinion_unique" UNIQUE("participant_id","opinion_id"),
	CONSTRAINT "vote_inactive_intent_check" CHECK (((((("withdrawn_at" is null)) and (("retired_at" is null)))) or (("current_content_id" is null))))
);

CREATE INDEX "comparison_answer_response_idx" ON "comparison_answer" ("comparison_response_id");

CREATE UNIQUE INDEX "comparison_answer_created_operation_unique" ON "comparison_answer" ("comparison_response_id","created_by_operation_id") WHERE ("created_by_operation_id" is not null);

CREATE UNIQUE INDEX "comparison_answer_cancelled_operation_unique" ON "comparison_answer" ("comparison_response_id","cancelled_by_operation_id") WHERE ("cancelled_by_operation_id" is not null);

CREATE UNIQUE INDEX "comparison_answer_active_response_position_unique" ON "comparison_answer" ("comparison_response_id","position") WHERE ("deleted_at" is null);

CREATE INDEX "comparison_response_conversation_idx" ON "comparison_response" ("conversation_id");

CREATE INDEX "conversation_email_update_scope_conversation_idx" ON "conversation_email_update_conversation" ("conversation_id","update_id");

CREATE UNIQUE INDEX "conversation_email_update_delivery_project_active_unique" ON "conversation_email_update_delivery" ("project_id") WHERE "status" IN ('preparing', 'queued', 'sending', 'stopping');

CREATE INDEX "conversation_email_update_delivery_materialization_idx" ON "conversation_email_update_delivery" ("status","updated_at","id");

CREATE INDEX "conversation_email_update_delivery_dispatch_idx" ON "conversation_email_update_delivery" ("status","dispatch_turn_at","id");

CREATE INDEX "conversation_email_update_delivery_project_history_idx" ON "conversation_email_update_delivery" ("project_id","accepted_at" DESC NULLS LAST,"update_id" DESC NULLS LAST);

CREATE INDEX "conversation_email_update_delivery_history_idx" ON "conversation_email_update_delivery" ("accepted_at" DESC NULLS LAST,"update_id" DESC NULLS LAST);

CREATE UNIQUE INDEX "conversation_email_update_email_suppression_active_unique" ON "conversation_email_update_email_suppression" ("canonical_email","reason") WHERE ("lifted_at" is null);

CREATE INDEX "conversation_email_update_email_suppression_credential_idx" ON "conversation_email_update_email_suppression" ("email_credential_id");

CREATE INDEX "conversation_email_update_recipient_scope_delivery_idx" ON "conversation_email_update_recipient_conversation" ("delivery_id","update_id");

CREATE INDEX "conversation_email_update_recipient_scope_update_idx" ON "conversation_email_update_recipient_conversation" ("update_id","conversation_id");

CREATE INDEX "conversation_email_update_recipient_dispatch_idx" ON "conversation_email_update_recipient" ("status","next_attempt_at","delivery_id","id");

CREATE INDEX "conversation_email_update_recipient_lease_expiry_idx" ON "conversation_email_update_recipient" ("lease_expires_at");

CREATE INDEX "conversation_email_update_recipient_frequency_idx" ON "conversation_email_update_recipient" ("user_id","status","provider_accepted_at","delivery_id");

CREATE UNIQUE INDEX "conversation_email_update_safety_organization_active_unique" ON "conversation_email_update_scope_safety_block" ("organization_id") WHERE "target_kind" = 'organization' AND "lifted_at" IS NULL;

CREATE UNIQUE INDEX "conversation_email_update_safety_project_active_unique" ON "conversation_email_update_scope_safety_block" ("project_id") WHERE "target_kind" = 'project' AND "lifted_at" IS NULL;

CREATE UNIQUE INDEX "conversation_email_update_safety_conversation_active_unique" ON "conversation_email_update_scope_safety_block" ("conversation_id") WHERE "target_kind" = 'conversation' AND "lifted_at" IS NULL;

CREATE UNIQUE INDEX "conversation_email_update_safety_facilitator_active_unique" ON "conversation_email_update_scope_safety_block" ("facilitator_user_id") WHERE "target_kind" = 'facilitator' AND "lifted_at" IS NULL;

CREATE INDEX "conversation_email_update_creator_created_idx" ON "conversation_email_update" ("created_by_user_id","created_at");

CREATE INDEX "conversation_email_update_test_requester_created_idx" ON "conversation_email_update_test_attempt" ("requested_by_user_id","created_at");

CREATE INDEX "conversation_email_update_test_claim_idx" ON "conversation_email_update_test_attempt" ("status","created_at");

CREATE INDEX "conversation_email_update_test_lease_expiry_idx" ON "conversation_email_update_test_attempt" ("lease_expires_at") WHERE "status" IN ('claimed', 'attempting');

CREATE UNIQUE INDEX "conversation_email_update_test_provider_message_unique" ON "conversation_email_update_test_attempt" ("provider_message_id") WHERE ("provider_message_id" is not null);

CREATE UNIQUE INDEX "conversation_email_update_user_complaint_active_unique" ON "conversation_email_update_user_complaint_suppression" ("user_id") WHERE ("lifted_at" is null);

CREATE INDEX "conversation_email_update_conversation_preference_scope_idx" ON "conversation_email_update_user_conversation_preference" ("conversation_id");

CREATE INDEX "conversation_email_update_project_preference_project_idx" ON "conversation_email_update_user_project_preference" ("project_id");

CREATE INDEX "conversation_deleted_idx" ON "conversation" ("deleted_at","id") WHERE ("deleted_at" is not null);

CREATE INDEX "conversation_feed_idx" ON "conversation" ("created_at" DESC,"id" DESC) WHERE "is_indexed" = true AND "is_importing" = false;

CREATE INDEX "conversation_type_importing_idx" ON "conversation" ("is_importing","conversation_type");

CREATE INDEX "conversation_vote_buffer_drain_idx" ON "conversation" ("id") WHERE "conversation_type" = 'polis' AND "is_closed" = true AND "vote_buffer_drained" = false AND "closed_finalized_at" IS NULL;

CREATE INDEX "conversation_project_id_idx" ON "conversation" ("project_id");

CREATE INDEX "conversation_project_timeline_idx" ON "conversation" ("project_id","is_importing","created_at" DESC,"id" DESC) WHERE ("current_content_id" is not null);

CREATE UNIQUE INDEX "email_active_unique" ON "email" ("email") WHERE "is_deleted" = false;

CREATE UNIQUE INDEX "email_active_primary_user_unique" ON "email" ("user_id") WHERE "type" = 'primary' AND "is_deleted" = false;

CREATE INDEX "email_idx" ON "email" ("email");

CREATE UNIQUE INDEX "gathering_response_author_unique" ON "gathering_response" ("conversation_id","author_id") WHERE ("deleted_at" is null);

CREATE INDEX "gathering_response_author_idx" ON "gathering_response" ("author_id");

CREATE INDEX "media_asset_pending_cleanup_idx" ON "media_asset" ("expires_at") WHERE ("deleted_at" is null);

CREATE UNIQUE INDEX "opinion_moderation_active_opinion_unique" ON "opinion_moderation" ("opinion_id") WHERE ("deleted_at" is null);

CREATE INDEX "opinion_deleted_idx" ON "opinion" ("deleted_at","id") WHERE ("deleted_at" is not null);

CREATE INDEX "opinion_authorId_idx" ON "opinion" ("author_id");

CREATE INDEX "opinion_author_active_created_id_idx" ON "opinion" ("author_id","created_at" DESC,"id" DESC) WHERE ("current_content_id" is not null);

CREATE INDEX "opinion_conversation_active_idx" ON "opinion" ("conversation_id","current_content_id");

CREATE INDEX "opinion_conversation_active_created_id_idx" ON "opinion" ("conversation_id","created_at" DESC,"id" DESC) WHERE ("current_content_id" is not null);

CREATE INDEX "organization_localization_logo_media_asset_idx" ON "organization_localization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);

CREATE UNIQUE INDEX "organization_membership_all_project_capability_active_unique" ON "organization_membership_all_project_capability" ("organization_membership_id","capability") WHERE ("deleted_at" is null);

CREATE UNIQUE INDEX "organization_membership_active_unique" ON "organization_membership" ("user_id","organization_id") WHERE ("deleted_at" is null);

CREATE INDEX "organization_membership_organization_idx" ON "organization_membership" ("organization_id");

CREATE INDEX "organization_membership_active_admin_idx" ON "organization_membership" ("organization_id","user_id") WHERE ((("deleted_at" is null)) and ("role" = 'admin'));

CREATE UNIQUE INDEX "organization_active_slug_unique" ON "organization" ("slug") WHERE "deleted_at" IS NULL;

CREATE INDEX "organization_logo_media_asset_idx" ON "organization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);

CREATE INDEX "organization_cover_media_asset_idx" ON "organization" ("cover_media_asset_id") WHERE ("cover_media_asset_id" is not null);

CREATE INDEX "premium_feature_entitlement_org_idx" ON "premium_feature_entitlement" ("organization_id","feature");

CREATE UNIQUE INDEX "project_contact_project_active_unique" ON "project_contact" ("project_id") WHERE ("deleted_at" is null);

CREATE INDEX "project_contact_organization_idx" ON "project_contact" ("organization_id") WHERE ("organization_id" is not null);

CREATE INDEX "project_content_banner_media_asset_idx" ON "project_content" ("banner_media_asset_id") WHERE ("banner_media_asset_id" is not null);

CREATE UNIQUE INDEX "project_content_translation_active_unique" ON "project_content_translation" ("project_content_id","display_language_code") WHERE ("deleted_at" is null);

CREATE UNIQUE INDEX "project_external_org_loc_active_unique" ON "project_external_organization_localization" ("external_organization_id","language_code") WHERE ("deleted_at" is null);

CREATE INDEX "project_external_org_loc_media_idx" ON "project_external_organization_localization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);

CREATE INDEX "project_external_organization_logo_media_asset_idx" ON "project_external_organization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);

CREATE UNIQUE INDEX "project_organization_attribution_order_active_unique" ON "project_organization_attribution" ("project_id","role","sort_order") WHERE ("deleted_at" is null);

CREATE INDEX "project_organization_attribution_organization_idx" ON "project_organization_attribution" ("organization_id") WHERE ("organization_id" is not null);

CREATE UNIQUE INDEX "project_organization_attribution_real_active_unique" ON "project_organization_attribution" ("project_id","role","organization_id") WHERE ((("organization_id" is not null)) and (("deleted_at" is null)));

CREATE UNIQUE INDEX "project_organization_attribution_external_active_unique" ON "project_organization_attribution" ("project_id","role","external_organization_id") WHERE ((("external_organization_id" is not null)) and (("deleted_at" is null)));

CREATE UNIQUE INDEX "project_organization_ownership_active_unique" ON "project_organization_ownership" ("project_id","organization_id") WHERE ("deleted_at" is null);

CREATE INDEX "project_organization_ownership_organization_idx" ON "project_organization_ownership" ("organization_id");

CREATE UNIQUE INDEX "project_public_slug_one_current_per_project" ON "project_public_slug" ("project_id") WHERE "is_current" = true;

CREATE UNIQUE INDEX "project_active_slug_unique" ON "project" ("slug") WHERE ("deleted_at" is null);

CREATE UNIQUE INDEX "project_active_default_organization_unique" ON "project" ("legacy_vue_default_for_organization_id") WHERE ("deleted_at" is null);

CREATE INDEX "user_account_deletion_deadline_idx" ON "user" ("deletion_requested_at","id") WHERE ("deletion_requested_at" is not null);

CREATE INDEX "vote_content_vote_idx" ON "vote_content" ("vote_id");

CREATE INDEX "vote_content_created_at_idx" ON "vote_content" USING brin ("created_at");

CREATE INDEX "vote_authorId_idx" ON "vote" ("author_id");

CREATE INDEX "vote_author_active_updated_id_idx" ON "vote" ("author_id","updated_at" DESC,"id" DESC) WHERE ("current_content_id" is not null);

CREATE INDEX "vote_opinion_active_idx" ON "vote" ("opinion_id","current_content_id");
