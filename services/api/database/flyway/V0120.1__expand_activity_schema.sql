-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';

CREATE TYPE "analysis_input_mode" AS ENUM('closing', 'live');
--> statement-breakpoint
CREATE TYPE "organization_invitation_status" AS ENUM('pending', 'accepted', 'declined', 'revoked', 'expired');
--> statement-breakpoint
CREATE TYPE "organization_role" AS ENUM('admin', 'manager', 'moderator');
--> statement-breakpoint
CREATE TABLE "analysis_input_baseline" (
	"input_snapshot_id" integer PRIMARY KEY,
	"baseline_input_snapshot_id" integer NOT NULL,
	"conversation_id" integer NOT NULL,
	"participant_indices" integer[] NOT NULL,
	"opinion_indices" integer[] NOT NULL,
	"source_vote_count" integer NOT NULL,
	"source_participant_count" integer NOT NULL,
	CONSTRAINT "analysis_input_baseline_source_counts_check" CHECK ((("source_vote_count" >= 0) and ("source_participant_count" >= 0) and ("source_participant_count" <= "source_vote_count")))
);
--> statement-breakpoint
CREATE TABLE "analysis_input_participant_eligibility" (
	"input_snapshot_id" integer,
	"participant_index" integer,
	"user_id" uuid,
	"is_account_hidden" boolean DEFAULT false NOT NULL,
	CONSTRAINT "analysis_input_participant_eligibility_pkey" PRIMARY KEY("input_snapshot_id","participant_index"),
	CONSTRAINT "analysis_input_participant_eligibility_account_unique" UNIQUE("input_snapshot_id","user_id"),
	CONSTRAINT "analysis_input_participant_eligibility_index_check" CHECK ("participant_index" >= 0),
	CONSTRAINT "analysis_input_participant_eligibility_detached_check" CHECK (((("user_id" is not null)) or ("is_account_hidden" = true)))
);
--> statement-breakpoint
CREATE TABLE "analysis_survey_choice_capture" (
	"survey_aggregate_snapshot_id" integer PRIMARY KEY,
	"baseline_input_snapshot_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "analysis_survey_choice" (
	"survey_aggregate_snapshot_id" integer,
	"participant_index" integer,
	"question_slug_id" varchar(8),
	"option_slug_ids" text[] NOT NULL,
	CONSTRAINT "analysis_survey_choice_pkey" PRIMARY KEY("survey_aggregate_snapshot_id","participant_index","question_slug_id"),
	CONSTRAINT "analysis_survey_choice_bounds" CHECK ((("participant_index" >= 0) and (cardinality("option_slug_ids") > 0)))
);
--> statement-breakpoint
CREATE TABLE "comparison_analysis_close" (
	"close_id" integer PRIMARY KEY,
	"conversation_id" integer NOT NULL,
	"original_stats_snapshot_id" integer NOT NULL UNIQUE,
	"closing_stats_snapshot_id" integer NOT NULL,
	"live_stats_snapshot_id" integer NOT NULL,
	"served_stats_snapshot_id" integer NOT NULL,
	"processed_closing_revision" bigint DEFAULT 0 NOT NULL,
	"failed_closing_revision" bigint,
	"failed_live_revision" bigint
);
--> statement-breakpoint
CREATE TABLE "comparison_input_baseline" (
	"input_snapshot_id" uuid PRIMARY KEY,
	"baseline_input_snapshot_id" uuid NOT NULL,
	"conversation_id" integer NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comparison_item_moderation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "comparison_item_moderation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"ranking_item_id" integer NOT NULL,
	"moderator_id" uuid,
	"action" text NOT NULL,
	"reason" varchar(1000) NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "comparison_item_moderation_action_check" CHECK ("action" in ('move', 'hide', 'restore'))
);
--> statement-breakpoint
CREATE TABLE "conversation_analysis_close" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conversation_analysis_close_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"conversation_id" integer NOT NULL,
	"close_epoch" uuid NOT NULL,
	"source_revision" bigint NOT NULL,
	"selected_input_mode" "analysis_input_mode" DEFAULT 'closing'::"analysis_input_mode" NOT NULL,
	"requested_result_revision" bigint,
	"served_input_mode" "analysis_input_mode" DEFAULT 'closing'::"analysis_input_mode" NOT NULL,
	"served_result_revision" bigint,
	"selection_revision" bigint DEFAULT 0 NOT NULL,
	"minimum_closing_result_revision" bigint DEFAULT 0 NOT NULL,
	"finalized_at" timestamp(0) NOT NULL,
	CONSTRAINT "conversation_analysis_close_epoch_unique" UNIQUE("conversation_id","close_epoch"),
	CONSTRAINT "conversation_analysis_close_scope_unique" UNIQUE("id","conversation_id"),
	CONSTRAINT "conversation_analysis_close_revision_check" CHECK ((("source_revision" >= 0) and ("selection_revision" >= 0) and ("minimum_closing_result_revision" >= 0) and (((("requested_result_revision" is null)) or ("requested_result_revision" > 0))) and (((("served_result_revision" is null)) or ("served_result_revision" > 0))) and ((("served_input_mode" = 'closing') or (("served_result_revision" is not null))))))
);
--> statement-breakpoint
CREATE TABLE "conversation_draft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"project_id" integer NOT NULL,
	"created_by_user_id" uuid,
	"conversation_type" "conversation_type" NOT NULL,
	"content" jsonb DEFAULT '{}' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(3),
	"published_at" timestamp(3),
	"published_conversation_id" integer UNIQUE,
	CONSTRAINT "conversation_draft_revision_check" CHECK ("revision" >= 0),
	CONSTRAINT "conversation_draft_published_link_check" CHECK (((("published_conversation_id" is null)) or (("published_at" is not null)))),
	CONSTRAINT "conversation_draft_terminal_state_check" CHECK (((("deleted_at" is null)) or (("published_at" is null))))
);
--> statement-breakpoint
CREATE TABLE "conversation_export_object" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"artifact_id" integer NOT NULL,
	"generation_attempt" integer NOT NULL,
	"bucket_name" text NOT NULL,
	"region" text NOT NULL,
	"s3_key" text NOT NULL,
	"upload_expires_at" timestamp(3) NOT NULL,
	"upload_finished_at" timestamp(3),
	"cleanup_requested_at" timestamp(3),
	"object_deleted_at" timestamp(3),
	"delete_attempts" integer DEFAULT 0 NOT NULL,
	"last_delete_attempt_at" timestamp(3),
	"lease_token" uuid,
	"lease_expires_at" timestamp(3),
	CONSTRAINT "conversation_export_object_address_unique" UNIQUE("bucket_name","s3_key"),
	CONSTRAINT "conversation_export_object_lease_check" CHECK (((((("lease_token" is null)) and (("lease_expires_at" is null)))) or (((("lease_token" is not null)) and (("lease_expires_at" is not null)))))),
	CONSTRAINT "conversation_export_object_attempts_check" CHECK ((("delete_attempts" >= 0) and ("generation_attempt" >= 0))),
	CONSTRAINT "conversation_export_object_deleted_check" CHECK (((("object_deleted_at" is null)) or (("cleanup_requested_at" is not null))))
);
--> statement-breakpoint
CREATE TABLE "conversation_link" (
	"target_conversation_id" integer PRIMARY KEY,
	"source_conversation_id" integer,
	"source_type_at_publish" "conversation_type" NOT NULL,
	"source_title_at_publish" text NOT NULL,
	CONSTRAINT "conversation_link_distinct_source" CHECK ("target_conversation_id" <> "source_conversation_id"),
	CONSTRAINT "conversation_link_source_type_check" CHECK ("source_type_at_publish" in ('gathering', 'polis'))
);
--> statement-breakpoint
CREATE TABLE "gathering_answer" (
	"config_id" integer NOT NULL,
	"content_id" integer,
	"field_id" uuid,
	"value" text NOT NULL,
	CONSTRAINT "gathering_answer_pkey" PRIMARY KEY("content_id","field_id"),
	CONSTRAINT "gathering_answer_length_check" CHECK (char_length("value") <= 5000)
);
--> statement-breakpoint
CREATE TABLE "gathering_answer_translation" (
	"content_id" integer,
	"field_id" uuid,
	"display_language_code" "display_language_code",
	"translated_value" text NOT NULL,
	"source_language_code" "spoken_language_code",
	CONSTRAINT "gathering_answer_translation_pkey" PRIMARY KEY("content_id","field_id","display_language_code")
);
--> statement-breakpoint
CREATE TABLE "gathering_config" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gathering_config_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"gathering_mode" text NOT NULL,
	"allow_new_responses" boolean NOT NULL,
	"response_visibility" text NOT NULL,
	CONSTRAINT "gathering_mode_check" CHECK ("gathering_mode" in ('new', 'amend')),
	CONSTRAINT "gathering_visibility_check" CHECK ("response_visibility" in ('everyone', 'facilitators'))
);
--> statement-breakpoint
CREATE TABLE "gathering_field" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"config_id" integer NOT NULL,
	"position" smallint NOT NULL,
	"label" varchar(200) NOT NULL,
	"required" boolean NOT NULL,
	"character_limit" integer NOT NULL,
	CONSTRAINT "gathering_field_config_position_unique" UNIQUE("config_id","position"),
	CONSTRAINT "gathering_field_config_id_unique" UNIQUE("config_id","id"),
	CONSTRAINT "gathering_field_position_check" CHECK ((("position" >= 1) and ("position" <= 6))),
	CONSTRAINT "gathering_field_limit_check" CHECK ((("character_limit" >= 1) and ("character_limit" <= 5000)))
);
--> statement-breakpoint
CREATE TABLE "gathering_field_translation" (
	"field_id" uuid,
	"display_language_code" "display_language_code",
	"translated_label" text NOT NULL,
	"source_language_code" "spoken_language_code",
	CONSTRAINT "gathering_field_translation_pkey" PRIMARY KEY("field_id","display_language_code")
);
--> statement-breakpoint
CREATE TABLE "gathering_moderation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gathering_moderation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"response_id" integer NOT NULL,
	"action" text NOT NULL,
	"moderator_id" uuid,
	"reason" varchar(1000) NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "gathering_moderation_action_check" CHECK ("action" in ('hide', 'move', 'restore'))
);
--> statement-breakpoint
CREATE TABLE "gathering_response_content" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gathering_response_content_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL UNIQUE,
	"response_id" integer NOT NULL,
	"config_id" integer NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "gathering_content_response_id_unique" UNIQUE("response_id","id"),
	CONSTRAINT "gathering_content_config_id_unique" UNIQUE("config_id","id")
);
--> statement-breakpoint
CREATE TABLE "gathering_response" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gathering_response_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(8) NOT NULL UNIQUE,
	"conversation_id" integer NOT NULL,
	"config_id" integer NOT NULL,
	"author_id" uuid,
	"is_seed" boolean DEFAULT false NOT NULL,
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
	CONSTRAINT "gathering_response_seed_author_check" CHECK ((("is_seed" = false) or (("author_id" is null)))),
	CONSTRAINT "gathering_response_author_check" CHECK ((("is_seed" = true) or (("author_id" is not null)) or (("account_hidden_at" is not null)))),
	CONSTRAINT "gathering_response_deletion_check" CHECK (((("deleted_at" is null)) or (("current_content_id" is null)))),
	CONSTRAINT "gathering_response_moderation_check" CHECK (((("moderation" is null)) or ("moderation" in ('hide', 'move')))),
	CONSTRAINT "gathering_response_provenance_check" CHECK (((((("source_conversation_slug_id" is null)) and (("source_conversation_type" is null)) and (("baseline_content_id" is null)) and (("source_conversation_id" is null)) and (("source_response_content_id" is null)))) or (((("source_conversation_slug_id" is not null)) and (("source_conversation_type" is not null)) and ("source_conversation_type" = 'gathering') and (("baseline_content_id" is not null))))))
);
--> statement-breakpoint
CREATE TABLE "mapping_generation_batch" (
	"generation_id" uuid,
	"batch_key" text,
	"findings" jsonb,
	"deleted_at" timestamp,
	CONSTRAINT "mapping_generation_batch_pkey" PRIMARY KEY("generation_id","batch_key")
);
--> statement-breakpoint
CREATE TABLE "mapping_generation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"draft_id" uuid NOT NULL,
	"requested_by" uuid,
	"project_id" integer NOT NULL,
	"source_id" integer,
	"context" jsonb,
	"provider" text DEFAULT 'bedrock' NOT NULL,
	"failure" text,
	"omitted_candidates" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"state_version" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"reserved_tokens" integer,
	"lease_token" uuid,
	"available_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp,
	CONSTRAINT "mapping_generation_reserved_tokens_check" CHECK ("reserved_tokens" >= 0),
	CONSTRAINT "mapping_generation_status_check" CHECK ("status" in ('queued', 'running', 'ready', 'failed', 'needs_refresh')),
	CONSTRAINT "mapping_generation_provider_check" CHECK ("provider" in ('bedrock', 'simulated')),
	CONSTRAINT "mapping_generation_failure_check" CHECK ("failure" in ('provider_unavailable', 'invalid_output', 'input_too_large', 'budget_exhausted', 'provider_configuration', 'selection_unavailable')),
	CONSTRAINT "mapping_generation_lease_check" CHECK ((((("status" = 'running') and (("lease_token" is not null)))) or ((("status" <> 'running') and (("lease_token" is null))))))
);
--> statement-breakpoint
CREATE TABLE "organization_invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" integer NOT NULL,
	"created_by_user_id" uuid,
	"role" "organization_role" NOT NULL,
	"status" "organization_invitation_status" DEFAULT 'pending'::"organization_invitation_status" NOT NULL,
	"recipient_email" varchar(254),
	"accepted_email_id" integer,
	"accepted_membership_id" integer UNIQUE,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"expires_at" timestamp(3) NOT NULL,
	"next_delivery_at" timestamp(3) DEFAULT now(),
	"delivery_lease_token" uuid,
	"delivery_attempts" integer DEFAULT 0 NOT NULL,
	"last_sent_at" timestamp(3),
	CONSTRAINT "organization_invitation_attempts_check" CHECK ("delivery_attempts" >= 0),
	CONSTRAINT "organization_invitation_email_canonical" CHECK ("recipient_email" = lower(btrim("recipient_email"))),
	CONSTRAINT "organization_invitation_expiry_check" CHECK ("expires_at" > "created_at"),
	CONSTRAINT "organization_invitation_state_check" CHECK ((((("status" = 'pending') and (("recipient_email" is not null)) and (("accepted_email_id" is null)) and (("accepted_membership_id" is null)))) or ((("status" = 'accepted') and (("recipient_email" is null)) and (("accepted_email_id" is not null)) and (("accepted_membership_id" is not null)))) or ((("status" in ('declined', 'revoked', 'expired')) and (("recipient_email" is null)) and (("accepted_email_id" is null)) and (("accepted_membership_id" is null))))))
);
--> statement-breakpoint
CREATE TABLE "polis_analysis_close_generation" (
	"conversation_id" integer,
	"data_generation" integer,
	"close_id" integer NOT NULL,
	"input_snapshot_id" integer,
	"published_at" timestamp,
	CONSTRAINT "polis_analysis_close_generation_pkey" PRIMARY KEY("conversation_id","data_generation"),
	CONSTRAINT "polis_analysis_close_generation_published_capture" CHECK (((("published_at" is null)) or (("input_snapshot_id" is not null)))),
	CONSTRAINT "polis_analysis_close_generation_positive" CHECK ("data_generation" >= 1)
);
--> statement-breakpoint
CREATE TABLE "polis_analysis_close" (
	"close_id" integer,
	"conversation_id" integer NOT NULL,
	"opinion_group_spec_id" integer,
	"original_view_snapshot_id" integer NOT NULL,
	CONSTRAINT "polis_analysis_close_pkey" PRIMARY KEY("close_id","opinion_group_spec_id")
);
--> statement-breakpoint
CREATE TABLE "prioritization_ranking_choice" (
	"conversation_id" integer,
	"revision" integer,
	"option_id" uuid,
	"label" varchar(120) NOT NULL,
	"source_set_key" varchar(64) DEFAULT '' NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "prioritization_ranking_choice_pkey" PRIMARY KEY("conversation_id","revision","option_id"),
	CONSTRAINT "ranking_choice_position_unique" UNIQUE("conversation_id","revision","position"),
	CONSTRAINT "ranking_choice_sources_unique" UNIQUE("conversation_id","revision","source_set_key"),
	CONSTRAINT "ranking_choice_source_key_check" CHECK (length("source_set_key") = 64),
	CONSTRAINT "ranking_choice_label_check" CHECK (((("label" is not null)) and ("label" ~ U&'[^\0009-\000d \00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'))),
	CONSTRAINT "ranking_choice_position_check" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "prioritization_ranking_config" (
	"conversation_id" integer,
	"revision" integer,
	"enabled" boolean DEFAULT true NOT NULL,
	"default_option_id" uuid,
	CONSTRAINT "prioritization_ranking_config_pkey" PRIMARY KEY("conversation_id","revision"),
	CONSTRAINT "ranking_config_revision_check" CHECK ("revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "prioritization_ranking_option" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"conversation_id" integer NOT NULL,
	"ranking_rule" text NOT NULL,
	CONSTRAINT "ranking_option_owner_unique" UNIQUE("conversation_id","id"),
	CONSTRAINT "ranking_option_rule_check" CHECK ("ranking_rule" = 'qv_cocm_v1')
);
--> statement-breakpoint
CREATE TABLE "prioritization_ranking_source" (
	"conversation_id" integer NOT NULL,
	"option_id" uuid,
	"position" integer,
	"project_id" integer,
	"project_question_id" uuid,
	"activity_question_id" integer,
	"semantic_version" integer,
	"mapping_conversation_id" integer,
	CONSTRAINT "prioritization_ranking_source_pkey" PRIMARY KEY("option_id","position"),
	CONSTRAINT "ranking_source_project_unique" UNIQUE("option_id","project_question_id"),
	CONSTRAINT "ranking_source_activity_unique" UNIQUE("option_id","activity_question_id"),
	CONSTRAINT "ranking_source_mapping_unique" UNIQUE("option_id","mapping_conversation_id"),
	CONSTRAINT "ranking_source_position_check" CHECK ("position" >= 0),
	CONSTRAINT "ranking_source_kind_check" CHECK (((num_nonnulls("project_question_id","activity_question_id","mapping_conversation_id") = 1) and (((((("activity_question_id" is null)) and (("project_id" is not null)))) or (((("activity_question_id" is not null)) and (("project_id" is null)))))) and (((((("mapping_conversation_id" is null)) and (("semantic_version" is not null)) and ("semantic_version" > 0))) or (((("mapping_conversation_id" is not null)) and (("semantic_version" is null))))))))
);
--> statement-breakpoint
CREATE TABLE "project_owner_preference" (
	"user_id" uuid PRIMARY KEY,
	"organization_id" integer
);
--> statement-breakpoint
CREATE TABLE "project_survey_answer" (
	"project_id" integer,
	"user_id" uuid,
	"question_id" uuid,
	"semantic_version" integer NOT NULL,
	"selected_option_ids" uuid[] NOT NULL,
	"deleted_at" timestamp(3),
	CONSTRAINT "project_survey_answer_pkey" PRIMARY KEY("project_id","user_id","question_id"),
	CONSTRAINT "project_survey_answer_version_positive" CHECK ("semantic_version" > 0)
);
--> statement-breakpoint
CREATE TABLE "project_survey_question_identity" (
	"project_id" integer,
	"question_id" uuid,
	CONSTRAINT "project_survey_question_identity_pkey" PRIMARY KEY("project_id","question_id")
);
--> statement-breakpoint
CREATE TABLE "project_survey_revision" (
	"project_id" integer,
	"revision" integer,
	"definition" jsonb,
	"source_version" uuid DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "project_survey_revision_pkey" PRIMARY KEY("project_id","revision"),
	CONSTRAINT "project_survey_revision_positive" CHECK ("revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "qv_allocation" (
	"version_id" uuid,
	"conversation_id" integer NOT NULL,
	"item_id" integer,
	"content_id" integer NOT NULL,
	"votes" smallint NOT NULL,
	"deleted_at" timestamp(3),
	CONSTRAINT "qv_allocation_pkey" PRIMARY KEY("version_id","item_id"),
	CONSTRAINT "qv_allocation_votes_check" CHECK ((("votes" <> 0) and ("votes" >= -10) and ("votes" <= 10)))
);
--> statement-breakpoint
CREATE TABLE "qv_calculation_state" (
	"conversation_id" integer PRIMARY KEY,
	"generation" integer DEFAULT 0 NOT NULL,
	"current_calculation_id" uuid,
	CONSTRAINT "qv_calculation_state_generation_check" CHECK ("generation" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qv_calculation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"conversation_id" integer NOT NULL,
	"generation" integer NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"input_snapshot_id" uuid,
	"lease_token" uuid,
	"lease_expires_at" timestamp(3),
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp(3) DEFAULT now() NOT NULL,
	"error_code" text,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"ready_at" timestamp(3),
	CONSTRAINT "qv_calculation_generation_unique" UNIQUE("conversation_id","generation"),
	CONSTRAINT "qv_calculation_id_conversation_unique" UNIQUE("id","conversation_id"),
	CONSTRAINT "qv_calculation_generation_check" CHECK ("generation" >= 1),
	CONSTRAINT "qv_calculation_attempt_check" CHECK ("attempt_count" >= 0),
	CONSTRAINT "qv_calculation_status_check" CHECK ("status" in ('queued', 'running', 'ready', 'failed')),
	CONSTRAINT "qv_calculation_lease_check" CHECK ((((("status" = 'running') and (("lease_token" is not null)) and (("lease_expires_at" is not null)))) or ((("status" <> 'running') and (("lease_token" is null)) and (("lease_expires_at" is null)))))),
	CONSTRAINT "qv_calculation_ready_check" CHECK ((((("status" = 'ready') and (("input_snapshot_id" is not null)) and (("ready_at" is not null)))) or ((("status" <> 'ready') and (("ready_at" is null))))))
);
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TABLE "qv_input_allocation" (
	"snapshot_id" uuid,
	"ballot_index" integer,
	"item_slug_id" varchar(8),
	"votes" smallint NOT NULL,
	CONSTRAINT "qv_input_allocation_pkey" PRIMARY KEY("snapshot_id","ballot_index","item_slug_id"),
	CONSTRAINT "qv_input_allocation_votes_check" CHECK ((("votes" <> 0) and ("votes" >= -10) and ("votes" <= 10)))
);
--> statement-breakpoint
CREATE TABLE "qv_input_ballot_eligibility" (
	"snapshot_id" uuid,
	"ballot_index" integer,
	"user_id" uuid,
	"is_account_hidden" boolean DEFAULT false NOT NULL,
	CONSTRAINT "qv_input_ballot_eligibility_pkey" PRIMARY KEY("snapshot_id","ballot_index"),
	CONSTRAINT "qv_input_ballot_eligibility_account_unique" UNIQUE("snapshot_id","user_id"),
	CONSTRAINT "qv_input_ballot_eligibility_detached_check" CHECK (((("user_id" is not null)) or ("is_account_hidden" = true)))
);
--> statement-breakpoint
CREATE TABLE "qv_input_ballot" (
	"snapshot_id" uuid,
	"ballot_index" integer,
	CONSTRAINT "qv_input_ballot_pkey" PRIMARY KEY("snapshot_id","ballot_index"),
	CONSTRAINT "qv_input_ballot_index_check" CHECK ("ballot_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qv_input_item" (
	"snapshot_id" uuid,
	"item_slug_id" varchar(8),
	"source_version" uuid NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"content" text,
	CONSTRAINT "qv_input_item_pkey" PRIMARY KEY("snapshot_id","item_slug_id"),
	CONSTRAINT "qv_input_item_position_check" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qv_input_snapshot" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"calculation_id" uuid NOT NULL UNIQUE,
	"credit_budget" integer NOT NULL,
	"credit_pricing" text NOT NULL,
	"allow_opposition" boolean NOT NULL,
	"statement_set_revision" integer NOT NULL,
	"rule_version" integer NOT NULL,
	"algorithm_version" integer NOT NULL,
	"participant_count" integer NOT NULL,
	"captured_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "qv_input_snapshot_id_calculation_unique" UNIQUE("id","calculation_id"),
	CONSTRAINT "qv_input_snapshot_provenance_check" CHECK ((("credit_budget" = 100) and ("credit_pricing" = 'quadratic') and ("rule_version" = 1) and ("algorithm_version" = 1) and ("participant_count" >= 0) and ("statement_set_revision" >= 0)))
);
--> statement-breakpoint
CREATE TABLE "qv_live_stats" (
	"conversation_id" integer PRIMARY KEY,
	"participant_count" integer DEFAULT 0 NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"refreshed_at" timestamp(3),
	"retry_after" timestamp(3),
	CONSTRAINT "qv_live_stats_count_check" CHECK ("participant_count" >= 0),
	CONSTRAINT "qv_live_stats_revision_check" CHECK ("revision" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qv_plural_batch" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "qv_plural_batch_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"request_id" uuid NOT NULL UNIQUE,
	"conversation_id" integer NOT NULL,
	"config_revision" integer NOT NULL,
	"close_id" integer NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"input_mode" "analysis_input_mode" NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"next_attempt_at" timestamp DEFAULT now() NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "plural_batch_capture_unique" UNIQUE("id","snapshot_id","input_mode"),
	CONSTRAINT "plural_batch_status_check" CHECK ("status" in ('queued', 'ready', 'superseded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "qv_plural_mapping_input" (
	"batch_id" integer,
	"mapping_conversation_id" integer,
	"view_snapshot_id" integer NOT NULL,
	"candidate_id" integer,
	"checked_preference_revision" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "qv_plural_mapping_input_pkey" PRIMARY KEY("batch_id","mapping_conversation_id")
);
--> statement-breakpoint
CREATE TABLE "qv_plural_result_item" (
	"result_id" integer,
	"snapshot_id" uuid NOT NULL,
	"item_slug_id" varchar(8),
	"support_hundredths" bigint NOT NULL,
	"opposition_hundredths" bigint NOT NULL,
	"net_hundredths" bigint NOT NULL,
	CONSTRAINT "qv_plural_result_item_pkey" PRIMARY KEY("result_id","item_slug_id"),
	CONSTRAINT "plural_result_sides_check" CHECK ((("support_hundredths" >= 0) and ("opposition_hundredths" >= 0)))
);
--> statement-breakpoint
CREATE TABLE "qv_plural_result" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "qv_plural_result_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"batch_id" integer NOT NULL,
	"option_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"input_mode" "analysis_input_mode" NOT NULL,
	"source_versions" jsonb NOT NULL,
	"coverage" jsonb NOT NULL,
	CONSTRAINT "plural_result_option_unique" UNIQUE("batch_id","option_id"),
	CONSTRAINT "plural_result_capture_unique" UNIQUE("id","snapshot_id")
);
--> statement-breakpoint
CREATE TABLE "qv_response_command" (
	"response_id" uuid,
	"command_id" uuid,
	"request_hash" varchar(64) NOT NULL,
	"result_revision" integer NOT NULL,
	"result_version_id" uuid,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(3),
	CONSTRAINT "qv_response_command_pkey" PRIMARY KEY("response_id","command_id"),
	CONSTRAINT "qv_command_revision_check" CHECK ("result_revision" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qv_response" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"participant_id" uuid NOT NULL CONSTRAINT "qv_response_participant_unique" UNIQUE,
	"conversation_id" integer NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"current_version_id" uuid,
	"account_hidden_at" timestamp(3),
	"deleted_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "qv_response_id_conversation_unique" UNIQUE("id","conversation_id"),
	CONSTRAINT "qv_response_revision_check" CHECK ("revision" >= 0),
	CONSTRAINT "qv_response_deleted_pointer_check" CHECK (((("deleted_at" is null)) or (("current_version_id" is null))))
);
--> statement-breakpoint
CREATE TABLE "qv_response_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"response_id" uuid NOT NULL,
	"conversation_id" integer NOT NULL,
	"statement_set_revision" integer NOT NULL,
	"credit_budget" integer DEFAULT 100 NOT NULL,
	"credit_pricing" varchar(16) DEFAULT 'quadratic' NOT NULL,
	"allow_opposition" boolean NOT NULL,
	"rule_version" integer DEFAULT 1 NOT NULL,
	"credits_spent" integer NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"deleted_at" timestamp(3),
	CONSTRAINT "qv_version_id_response_unique" UNIQUE("id","response_id"),
	CONSTRAINT "qv_version_id_conversation_unique" UNIQUE("id","conversation_id"),
	CONSTRAINT "qv_version_revision_check" CHECK ("statement_set_revision" >= 0),
	CONSTRAINT "qv_version_budget_check" CHECK ((("credit_budget" = 100) and ("credit_pricing" = 'quadratic') and ("rule_version" = 1) and ("credits_spent" >= 1) and ("credits_spent" <= "credit_budget")))
);
--> statement-breakpoint
CREATE TABLE "qv_result_item" (
	"snapshot_id" uuid,
	"item_slug_id" varchar(8),
	"support_units" bigint NOT NULL,
	"opposition_units" bigint NOT NULL,
	"net_units" bigint NOT NULL,
	"supporting_participant_count" integer NOT NULL,
	"opposing_participant_count" integer NOT NULL,
	"rank" integer NOT NULL,
	CONSTRAINT "qv_result_item_pkey" PRIMARY KEY("snapshot_id","item_slug_id"),
	CONSTRAINT "qv_result_item_totals_check" CHECK ((("support_units" >= 0) and ("opposition_units" >= 0) and ("net_units" = "support_units" - "opposition_units") and ("supporting_participant_count" >= 0) and ("opposing_participant_count" >= 0) and ("rank" >= 1)))
);
--> statement-breakpoint
CREATE TABLE "qv_stats_refresh" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "qv_stats_refresh_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"conversation_id" integer NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"processed_at" timestamp(3)
);
--> statement-breakpoint
CREATE TABLE "ranking_input_answer" (
	"input_snapshot_id" uuid,
	"participant_index" integer,
	"position" integer,
	"best_slug_id" varchar(8) NOT NULL,
	"worst_slug_id" varchar(8) NOT NULL,
	"candidate_set" text[] NOT NULL,
	"effective_candidate_set" text[] NOT NULL,
	CONSTRAINT "ranking_input_answer_pkey" PRIMARY KEY("input_snapshot_id","participant_index","position"),
	CONSTRAINT "ranking_input_answer_choices_check" CHECK ((("position" >= 0) and ("best_slug_id" <> "worst_slug_id"))),
	CONSTRAINT "ranking_input_answer_candidates_check" CHECK (((cardinality("candidate_set") BETWEEN 2 AND 4) and (cardinality("effective_candidate_set") BETWEEN 2 AND 4) and ("candidate_set" @> "effective_candidate_set") and ("effective_candidate_set" @> ARRAY["best_slug_id"::text, "worst_slug_id"::text])))
);
--> statement-breakpoint
CREATE TABLE "ranking_input_item" (
	"input_snapshot_id" uuid,
	"item_slug_id" varchar(8),
	"position" integer NOT NULL,
	CONSTRAINT "ranking_input_item_pkey" PRIMARY KEY("input_snapshot_id","item_slug_id"),
	CONSTRAINT "ranking_input_item_position_unique" UNIQUE("input_snapshot_id","position"),
	CONSTRAINT "ranking_input_item_position_check" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ranking_input_participant_eligibility" (
	"input_snapshot_id" uuid,
	"participant_index" integer,
	"user_id" uuid,
	"is_account_hidden" boolean DEFAULT false NOT NULL,
	CONSTRAINT "ranking_input_participant_eligibility_pkey" PRIMARY KEY("input_snapshot_id","participant_index"),
	CONSTRAINT "ranking_input_participant_eligibility_account_unique" UNIQUE("input_snapshot_id","user_id"),
	CONSTRAINT "ranking_input_participant_eligibility_detached_check" CHECK (((("user_id" is not null)) or ("is_account_hidden" = true)))
);
--> statement-breakpoint
CREATE TABLE "ranking_input_participant" (
	"input_snapshot_id" uuid,
	"participant_index" integer,
	CONSTRAINT "ranking_input_participant_pkey" PRIMARY KEY("input_snapshot_id","participant_index"),
	CONSTRAINT "ranking_input_participant_index_check" CHECK ("participant_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ranking_input_snapshot" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"stats_snapshot_id" integer UNIQUE,
	"conversation_id" integer NOT NULL,
	"comparison_method" "ranking_mode" NOT NULL,
	"scoring_input_revision" bigint NOT NULL,
	"algorithm_version" integer NOT NULL,
	"solidago_version" varchar(100) NOT NULL,
	"pipeline_config" jsonb NOT NULL,
	"participant_count" integer NOT NULL,
	"item_count" integer NOT NULL,
	"answer_count" integer NOT NULL,
	"sealed_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	CONSTRAINT "ranking_input_id_conversation_unique" UNIQUE("id","conversation_id"),
	CONSTRAINT "ranking_input_snapshot_bounds_check" CHECK ((("participant_count" >= 0) and ("scoring_input_revision" >= 0) and ("algorithm_version" >= 1) and ("item_count" >= 0) and ("answer_count" >= 0))),
	CONSTRAINT "ranking_input_published_sealed_check" CHECK (((("stats_snapshot_id" is null)) or (("sealed_at" is not null))))
);
--> statement-breakpoint
CREATE TABLE "ranking_item_origin" (
	"ranking_item_id" integer PRIMARY KEY,
	"gathering_response_content_id" integer,
	"opinion_content_id" integer,
	CONSTRAINT "ranking_item_origin_at_most_one_source" CHECK (((("gathering_response_content_id" is null)) or (("opinion_content_id" is null))))
);
--> statement-breakpoint
CREATE TABLE "retired_device_key" (
	"did_write" varchar(1000) PRIMARY KEY,
	"retired_at" timestamp(3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "survey_choice_capture_source" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "survey_choice_capture_source_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"capture_id" bigint NOT NULL,
	"project_id" integer,
	"project_survey_revision" integer,
	"survey_config_id" integer,
	"survey_config_revision" integer,
	CONSTRAINT "capture_source_id_unique" UNIQUE("capture_id","id"),
	CONSTRAINT "capture_source_project_unique" UNIQUE("capture_id","project_id"),
	CONSTRAINT "capture_source_config_unique" UNIQUE("capture_id","survey_config_id"),
	CONSTRAINT "capture_source_revision_pair" CHECK (((("project_id" is null) <> ("survey_config_id" is null)) and (("project_id" is null) = ("project_survey_revision" is null)) and (("survey_config_id" is null) = ("survey_config_revision" is null))))
);
--> statement-breakpoint
CREATE TABLE "survey_choice_capture" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "survey_choice_capture_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"conversation_id" integer NOT NULL,
	"mapping_input_snapshot_id" integer,
	"qv_input_snapshot_id" uuid UNIQUE,
	CONSTRAINT "survey_choice_capture_one_input" CHECK (("mapping_input_snapshot_id" is null) <> ("qv_input_snapshot_id" is null))
);
--> statement-breakpoint
CREATE TABLE "survey_choice_cleanup_sweep" (
	"singleton" boolean PRIMARY KEY DEFAULT true,
	"after_capture_id" bigint DEFAULT 0 NOT NULL,
	"through_capture_id" bigint,
	"another_pass" boolean DEFAULT false NOT NULL,
	"had_errors" boolean DEFAULT false NOT NULL,
	"next_sweep_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "survey_choice_sweep_singleton" CHECK ("singleton" = true),
	CONSTRAINT "survey_choice_sweep_cursor" CHECK ((("after_capture_id" >= 0) and (((((("through_capture_id" is not null)) and ("through_capture_id" >= "after_capture_id"))) or (((("through_capture_id" is null)) and ("after_capture_id" = 0)))))))
);
--> statement-breakpoint
CREATE TABLE "survey_choice_selection" (
	"capture_id" bigint,
	"question_id" integer,
	"participant_index" integer,
	"option_id" integer,
	CONSTRAINT "survey_choice_selection_pkey" PRIMARY KEY("capture_id","question_id","participant_index","option_id"),
	CONSTRAINT "survey_selection_index_nonnegative" CHECK ("participant_index" >= 0)
);
--> statement-breakpoint
ALTER TABLE "maxdiff_comparison" RENAME TO "comparison_answer";
--> statement-breakpoint
ALTER TABLE "maxdiff_result" RENAME TO "comparison_response";
--> statement-breakpoint
ALTER TABLE "maxdiff_user_entity_score" RENAME TO "comparison_user_entity_score";
--> statement-breakpoint
ALTER TABLE "comparison_answer" RENAME COLUMN "maxdiff_result_id" TO "comparison_response_id";
--> statement-breakpoint
ALTER TABLE "comparison_user_entity_score" RENAME COLUMN "maxdiff_result_id" TO "comparison_response_id";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_auto_provisioned_for_organization_id_unique";
--> statement-breakpoint
ALTER TABLE "comparison_user_entity_score" RENAME CONSTRAINT "maxdiff_user_entity_score_display_score_check" TO "comparison_user_entity_score_display_score_check";
--> statement-breakpoint
ALTER INDEX "maxdiff_comparison_result_idx" RENAME TO "comparison_answer_response_idx";
--> statement-breakpoint
ALTER INDEX "maxdiff_comparison_active_result_position_unique" RENAME TO "comparison_answer_active_response_position_unique";
--> statement-breakpoint
ALTER INDEX "maxdiff_result_conversation_idx" RENAME TO "comparison_response_conversation_idx";
--> statement-breakpoint
ALTER INDEX "maxdiff_user_entity_score_result_score_idx" RENAME TO "comparison_user_entity_score_response_score_idx";
--> statement-breakpoint
ALTER INDEX "maxdiff_user_entity_score_deleted_idx" RENAME TO "comparison_user_entity_score_deleted_idx";
--> statement-breakpoint
ALTER TABLE "comparison_answer" RENAME CONSTRAINT "maxdiff_comparison_maxdiff_result_id_maxdiff_result_id_fk" TO "comparison_answer_response_fk";
--> statement-breakpoint
ALTER TABLE "comparison_user_entity_score" RENAME CONSTRAINT "maxdiff_user_entity_score_maxdiff_result_id_maxdiff_result_id_f" TO "comparison_user_entity_score_response_fk";
--> statement-breakpoint
ALTER TABLE "analysis_input_snapshot" ADD COLUMN "payload_version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "analysis_work_state" ADD COLUMN "uses_closing_inputs" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "comparison_response" ADD COLUMN "detached_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "content_translation_work" ADD COLUMN "gathering_field_id" uuid;
--> statement-breakpoint
ALTER TABLE "content_translation_work" ADD COLUMN "gathering_response_content_id" integer;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_test_attempt" ADD COLUMN "sender_purged_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "source_data_generation" integer;
--> statement-breakpoint
ALTER TABLE "conversation_export_generation" ADD COLUMN "pinned_input_mode" "analysis_input_mode" DEFAULT 'live'::"analysis_input_mode" NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_import" ADD COLUMN "requester_purged_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "survey_revision_offset" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "deleted_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "credit_voting_config_id" integer;
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "gathering_config_id" integer;
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "prioritization_type" text;
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "participation_mode_settings_source" text DEFAULT 'conversation_override' NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_view_snapshot" ADD COLUMN "close_replacement_generation" integer;
--> statement-breakpoint
ALTER TABLE "email" ADD COLUMN "reserved_for_recovery" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "opinion" ADD COLUMN "deleted_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "opinion" ADD COLUMN "account_hidden_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "opinion" ADD COLUMN "account_hidden_content_retained" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "opinion" ADD COLUMN "vote_notification_voter_high_water_mark" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_membership" ADD COLUMN "role" "organization_role";
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "retired_for_account_deletion_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "phone" ADD COLUMN "reserved_for_recovery" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "polis_conversation_config" ADD COLUMN "allow_participant_statements" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "polis_conversation_config" ADD COLUMN "facilitator_preference_revision" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "participation_mode" "participation_mode" DEFAULT 'guest'::"participation_mode" NOT NULL;
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "retired_for_account_deletion_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "ranking_conversation_config" ADD COLUMN "allow_participant_statements" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "ranking_conversation_stats_item" ADD COLUMN "excluded_by_moderation" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "ranking_conversation_stats_snapshot" ADD COLUMN "reused_input_snapshot_id" uuid;
--> statement-breakpoint
ALTER TABLE "ranking_conversation_stats_snapshot" ADD COLUMN "derived_from_close_id" integer;
--> statement-breakpoint
ALTER TABLE "ranking_item_content" ADD COLUMN "content" text;
--> statement-breakpoint
ALTER TABLE "ranking_item_content" ADD COLUMN "content_plain_text" text;
--> statement-breakpoint
ALTER TABLE "ranking_item_content" ADD COLUMN "origin_kind" text;
--> statement-breakpoint
ALTER TABLE "ranking_item_content_translation" ADD COLUMN "translated_content" text;
--> statement-breakpoint
ALTER TABLE "ranking_item_content_translation" ADD COLUMN "translated_content_plain_text" text;
--> statement-breakpoint
ALTER TABLE "ranking_item" ADD COLUMN "deleted_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "ranking_item" ADD COLUMN "account_hidden_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "ranking_item" ADD COLUMN "account_hidden_content_retained" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "ranking_item" ADD COLUMN "moderation" text;
--> statement-breakpoint
ALTER TABLE "ranking_item" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "realtime_event_dispatch_state" ADD COLUMN "replay_floor_delivery_id" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "realtime_event_outbox" ADD COLUMN "delivered_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "survey_aggregate_option" ADD COLUMN "project_option_id" uuid;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ADD COLUMN "capture_id" bigint;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ADD COLUMN "source_id" bigint;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ADD COLUMN "project_question_id" uuid;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ADD COLUMN "activity_content_public_id" uuid;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ADD COLUMN "min_selections" integer;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ADD COLUMN "max_selections" integer;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ADD COLUMN "survey_choice_capture_id" bigint;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ADD COLUMN "source_survey_aggregate_snapshot_id" integer;
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "contribution_revision" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "deletion_reason" text;
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "deletion_requested_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "recoverable_until" timestamp(3);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "purge_started_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "vote" ADD COLUMN "withdrawn_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "vote" ADD COLUMN "retired_at" timestamp(3);
--> statement-breakpoint
ALTER TABLE "zk_passport" ADD COLUMN "reserved_for_recovery" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TYPE "conversation_type" RENAME VALUE 'ranking' TO 'prioritizing';
--> statement-breakpoint
ALTER TABLE "conversation_moderation" ALTER COLUMN "author_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_report" ALTER COLUMN "author_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "opinion_report" ALTER COLUMN "author_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "opinion" ALTER COLUMN "author_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_import" ALTER COLUMN "user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "comparison_response" ALTER COLUMN "participant_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "opinion_group_user" ALTER COLUMN "user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_option" ALTER COLUMN "option_slug_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ALTER COLUMN "survey_aggregate_snapshot_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_question" ALTER COLUMN "question_slug_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ALTER COLUMN "survey_config_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "survey_aggregate_snapshot" ALTER COLUMN "survey_config_revision" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "ranking_item" ALTER COLUMN "author_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "ranking_conversation_stats_item" ALTER COLUMN "ranking_item_content_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery" ALTER COLUMN "accepted_by_user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_scope_safety_block" ALTER COLUMN "created_by_user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update" ALTER COLUMN "created_by_user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_test_attempt" ALTER COLUMN "requested_by_user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_test_attempt" ALTER COLUMN "destination_email_credential_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_test_attempt" ALTER COLUMN "destination_email_snapshot" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "comparison_user_entity_score" RENAME CONSTRAINT "maxdiff_user_entity_score_maxdiff_result_id_entity_slug_id_unique" TO "comparison_user_entity_score_response_entity_unique";
--> statement-breakpoint
CREATE INDEX "analysis_input_baseline_source_idx" ON "analysis_input_baseline" ("baseline_input_snapshot_id");
--> statement-breakpoint
CREATE INDEX "analysis_input_participant_eligibility_user_idx" ON "analysis_input_participant_eligibility" ("user_id");
--> statement-breakpoint
CREATE INDEX "analysis_survey_choice_capture_input_idx" ON "analysis_survey_choice_capture" ("baseline_input_snapshot_id");
--> statement-breakpoint
CREATE INDEX "comparison_input_baseline_source_idx" ON "comparison_input_baseline" ("baseline_input_snapshot_id","conversation_id");
--> statement-breakpoint
CREATE INDEX "comparison_item_moderation_item_idx" ON "comparison_item_moderation" ("ranking_item_id","id");
--> statement-breakpoint
CREATE INDEX "conversation_draft_project_idx" ON "conversation_draft" ("project_id");
--> statement-breakpoint
CREATE INDEX "conversation_draft_active_list_idx" ON "conversation_draft" ("project_id","created_at","id") WHERE ((("deleted_at" is null)) and (("published_at" is null)));
--> statement-breakpoint
CREATE INDEX "conversation_draft_created_by_idx" ON "conversation_draft" ("created_by_user_id") WHERE ("created_by_user_id" is not null);
--> statement-breakpoint
CREATE INDEX "conversation_export_object_artifact_idx" ON "conversation_export_object" ("artifact_id");
--> statement-breakpoint
CREATE INDEX "conversation_export_object_cleanup_idx" ON "conversation_export_object" ("cleanup_requested_at","id") WHERE ("object_deleted_at" is null);
--> statement-breakpoint
CREATE INDEX "conversation_link_source_idx" ON "conversation_link" ("source_conversation_id") WHERE ("source_conversation_id" is not null);
--> statement-breakpoint
CREATE INDEX "gathering_moderation_response_idx" ON "gathering_moderation" ("response_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "gathering_response_author_unique" ON "gathering_response" ("conversation_id","author_id") WHERE "is_seed" = false;
--> statement-breakpoint
CREATE INDEX "gathering_response_author_idx" ON "gathering_response" ("author_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "mapping_generation_active_draft" ON "mapping_generation" ("draft_id") WHERE ("deleted_at" is null);
--> statement-breakpoint
CREATE INDEX "mapping_generation_claim" ON "mapping_generation" ("provider","available_at","id") WHERE ((("deleted_at" is null)) and ("status" in ('queued', 'running')));
--> statement-breakpoint
CREATE INDEX "mapping_generation_context_expiry" ON "mapping_generation" ("created_at","id") WHERE ((("deleted_at" is null)) and (("context" is not null)));
--> statement-breakpoint
CREATE INDEX "mapping_generation_project_budget" ON "mapping_generation" ("project_id","created_at");
--> statement-breakpoint
CREATE INDEX "mapping_generation_user_budget" ON "mapping_generation" ("requested_by","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitation_pending_unique" ON "organization_invitation" ("organization_id","recipient_email") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "organization_invitation_recipient_idx" ON "organization_invitation" ("recipient_email") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "organization_invitation_created_at_idx" ON "organization_invitation" ("created_at");
--> statement-breakpoint
CREATE INDEX "organization_invitation_delivery_idx" ON "organization_invitation" ("next_delivery_at","id") WHERE (("status" = 'pending') and (("next_delivery_at" is not null)));
--> statement-breakpoint
CREATE INDEX "polis_analysis_close_generation_close_idx" ON "polis_analysis_close_generation" ("close_id");
--> statement-breakpoint
CREATE INDEX "polis_analysis_close_generation_published_idx" ON "polis_analysis_close_generation" ("close_id","data_generation" DESC NULLS LAST) WHERE ("published_at" is not null);
--> statement-breakpoint
CREATE INDEX "polis_analysis_close_original_view_idx" ON "polis_analysis_close" ("original_view_snapshot_id");
--> statement-breakpoint
CREATE INDEX "ranking_choice_option_idx" ON "prioritization_ranking_choice" ("option_id");
--> statement-breakpoint
CREATE INDEX "project_survey_answer_user_idx" ON "project_survey_answer" ("user_id");
--> statement-breakpoint
CREATE INDEX "qv_allocation_deleted_idx" ON "qv_allocation" ("deleted_at") WHERE ("deleted_at" is not null);
--> statement-breakpoint
CREATE INDEX "qv_calculation_claim_idx" ON "qv_calculation" ("next_attempt_at","created_at") WHERE "status" in ('queued', 'running');
--> statement-breakpoint
CREATE INDEX "qv_input_ballot_eligibility_user_idx" ON "qv_input_ballot_eligibility" ("user_id");
--> statement-breakpoint
CREATE INDEX "qv_live_stats_refresh_idx" ON "qv_live_stats" ("refreshed_at","conversation_id");
--> statement-breakpoint
CREATE INDEX "plural_batch_claim_idx" ON "qv_plural_batch" ("next_attempt_at","id") WHERE "status" = 'queued';
--> statement-breakpoint
CREATE INDEX "plural_batch_scope_idx" ON "qv_plural_batch" ("close_id","input_mode","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "plural_result_frozen_unique" ON "qv_plural_result" ("option_id","snapshot_id") WHERE "input_mode" = 'closing';
--> statement-breakpoint
CREATE INDEX "qv_command_deleted_idx" ON "qv_response_command" ("deleted_at") WHERE ("deleted_at" is not null);
--> statement-breakpoint
CREATE INDEX "qv_response_conversation_active_idx" ON "qv_response" ("conversation_id") WHERE ((("current_version_id" is not null)) and (("deleted_at" is null)) and (("account_hidden_at" is null)));
--> statement-breakpoint
CREATE INDEX "qv_version_response_idx" ON "qv_response_version" ("response_id");
--> statement-breakpoint
CREATE INDEX "qv_version_deleted_idx" ON "qv_response_version" ("deleted_at") WHERE ("deleted_at" is not null);
--> statement-breakpoint
CREATE INDEX "qv_stats_refresh_pending_idx" ON "qv_stats_refresh" ("conversation_id","id") WHERE ("processed_at" is null);
--> statement-breakpoint
CREATE INDEX "ranking_input_participant_eligibility_user_idx" ON "ranking_input_participant_eligibility" ("user_id");
--> statement-breakpoint
CREATE INDEX "ranking_input_snapshot_conversation_idx" ON "ranking_input_snapshot" ("conversation_id","stats_snapshot_id");
--> statement-breakpoint
CREATE INDEX "ranking_input_snapshot_prepared_idx" ON "ranking_input_snapshot" ("conversation_id","scoring_input_revision","created_at","id") WHERE ((("stats_snapshot_id" is null)) and (("sealed_at" is not null)));
--> statement-breakpoint
CREATE INDEX "ranking_item_origin_gathering_content_idx" ON "ranking_item_origin" ("gathering_response_content_id") WHERE ("gathering_response_content_id" is not null);
--> statement-breakpoint
CREATE INDEX "ranking_item_origin_opinion_content_idx" ON "ranking_item_origin" ("opinion_content_id") WHERE ("opinion_content_id" is not null);
--> statement-breakpoint
CREATE INDEX "survey_choice_capture_mapping_idx" ON "survey_choice_capture" ("mapping_input_snapshot_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty(target_conversation_id integer)
RETURNS void
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        scoring_invalidation_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation
    WHERE conversation.id = target_conversation_id
      AND conversation.ranking_config_id = config.id
      AND conversation.conversation_type = 'prioritizing';
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_inserted_comparisons()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation
    WHERE conversation.ranking_config_id = config.id
      AND conversation.id IN (
          SELECT DISTINCT result.conversation_id
          FROM inserted_comparisons comparison
          JOIN comparison_response result ON result.id = comparison.comparison_response_id
      );
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_updated_comparisons()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        scoring_invalidation_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation
    WHERE conversation.ranking_config_id = config.id
      AND conversation.id IN (
          SELECT DISTINCT result.conversation_id
          FROM (
              SELECT comparison_response_id FROM inserted_comparisons
              UNION
              SELECT comparison_response_id FROM deleted_comparisons
          ) comparison
          JOIN comparison_response result ON result.id = comparison.comparison_response_id
      );
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_deleted_comparisons()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE ranking_conversation_config config
    SET scoring_input_revision = config.scoring_input_revision + 1,
        scoring_invalidation_revision = config.scoring_input_revision + 1,
        updated_at = now()
    FROM conversation
    WHERE conversation.ranking_config_id = config.id
      AND conversation.id IN (
          SELECT DISTINCT result.conversation_id
          FROM deleted_comparisons comparison
          JOIN comparison_response result ON result.id = comparison.comparison_response_id
      );
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_dirty_from_deleted_user()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    target_config_id integer;
    target_revision bigint;
BEGIN
    FOR target_config_id IN
        SELECT config.id
        FROM ranking_conversation_config config
        JOIN conversation scope ON scope.ranking_config_id = config.id
        WHERE EXISTS (
            SELECT 1 FROM comparison_response result
            WHERE result.conversation_id = scope.id
              AND result.participant_id = NEW.id
        ) OR EXISTS (
            SELECT 1 FROM ranking_item item
            WHERE item.conversation_id = scope.id AND item.author_id = NEW.id
              AND NOT item.is_seed AND item.current_content_id IS NOT NULL
        )
        ORDER BY scope.id
    LOOP
        UPDATE ranking_conversation_config config
        SET scoring_input_revision = config.scoring_input_revision + 1,
            scoring_invalidation_revision = config.scoring_input_revision + 1,
            updated_at = now()
        WHERE config.id = target_config_id
        RETURNING scoring_input_revision INTO target_revision;
        UPDATE conversation
        SET closing_target_revision = target_revision
        WHERE ranking_config_id = target_config_id AND is_closed
          AND closed_finalized_at IS NULL;
    END LOOP;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ranking_scoring_input_deleted_user ON "user";
CREATE TRIGGER ranking_scoring_input_deleted_user
AFTER UPDATE OF is_deleted ON "user"
FOR EACH ROW
WHEN (OLD.is_deleted IS DISTINCT FROM NEW.is_deleted)
EXECUTE FUNCTION mark_ranking_scoring_input_dirty_from_deleted_user();
