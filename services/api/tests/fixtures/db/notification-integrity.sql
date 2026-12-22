-- WARNING: GENERATED FROM services/shared-backend/src/schema.ts. DO NOT EDIT.
-- Regenerate with: make sync-api-test-db-fixtures

CREATE TYPE "export_cancellation_reason_enum" AS ENUM('duplicate_in_batch', 'cooldown_active');

CREATE TYPE "export_failure_reason_enum" AS ENUM('processing_error', 'timeout', 'server_restart', 'snapshot_deleted', 'snapshot_incomplete');

CREATE TYPE "notification_type_enum" AS ENUM('opinion_vote', 'new_opinion', 'export_started', 'export_completed', 'export_failed', 'export_cancelled', 'import_started', 'import_completed', 'import_failed', 'security_add_email', 'contribution_decision', 'participant_moderation', 'follow_up_published');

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

CREATE TABLE "notification_export" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_export_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"notification_id" integer NOT NULL CONSTRAINT "notification_export_notification_unique" UNIQUE,
	"export_request_id" integer,
	"export_slug_id" varchar(8) NOT NULL,
	"conversation_id" integer NOT NULL,
	"failure_reason" "export_failure_reason_enum",
	"cancellation_reason" "export_cancellation_reason_enum",
	"created_at" timestamp(0) DEFAULT now() NOT NULL
);

CREATE TABLE "notification_import" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_import_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"notification_id" integer NOT NULL CONSTRAINT "notification_import_notification_unique" UNIQUE,
	"import_id" integer NOT NULL,
	"conversation_id" integer,
	"created_at" timestamp(0) DEFAULT now() NOT NULL
);

CREATE TABLE "notification_new_opinion" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_new_opinion_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"notification_id" integer NOT NULL CONSTRAINT "notification_new_opinion_notification_unique" UNIQUE,
	"author_id" uuid NOT NULL,
	"opinion_id" integer NOT NULL,
	"conversation_id" integer NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL
);

CREATE TABLE "notification_opinion_vote" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_opinion_vote_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"notification_id" integer NOT NULL CONSTRAINT "notification_opinion_vote_notification_unique" UNIQUE,
	"opinion_id" integer NOT NULL,
	"conversation_id" integer NOT NULL,
	"num_votes" integer DEFAULT 1 NOT NULL,
	"is_seed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "notification_opinion_vote_positive_count" CHECK ("num_votes" >= 1)
);

CREATE TABLE "notification" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug_id" varchar(8) NOT NULL UNIQUE,
	"user_id" uuid NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"notification_type" "notification_type_enum" NOT NULL,
	"follow_up_conversation_id" integer,
	"security_key" varchar(64),
	"created_at" timestamp(0) DEFAULT now() NOT NULL,
	CONSTRAINT "notification_follow_up_target" CHECK (("notification_type"::text = 'follow_up_published') = (("follow_up_conversation_id" is not null)))
);

CREATE INDEX "notification_user_created_id_idx" ON "notification" ("user_id","created_at" DESC,"id" DESC);

CREATE UNIQUE INDEX "notification_user_security_key_unique" ON "notification" ("user_id","security_key");
