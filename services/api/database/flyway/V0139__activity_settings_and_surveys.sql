SET LOCAL lock_timeout = '5s';

ALTER TYPE "notification_type_enum" ADD VALUE 'follow_up_published';
CREATE TABLE "geographic_area" (
	"edition" varchar(64),
	"code" varchar(64),
	"name" varchar(200) NOT NULL,
	"level" text NOT NULL,
	"ancestors" text[] NOT NULL,
	"localized_names" jsonb DEFAULT '{}' NOT NULL,
	"search" text NOT NULL,
	CONSTRAINT "geographic_area_pkey" PRIMARY KEY("edition","code")
);
CREATE TABLE "geographic_dataset" (
	"edition" varchar(64) PRIMARY KEY,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"area_count" integer NOT NULL
);
CREATE TABLE "survey_geographic_choice" (
	"option_id" integer NOT NULL,
	"question_content_id" integer,
	"display_order" integer,
	"edition" varchar(64) NOT NULL,
	"code" varchar(64),
	"outside" boolean NOT NULL,
	CONSTRAINT "survey_geographic_choice_pkey" PRIMARY KEY("question_content_id","display_order"),
	CONSTRAINT "survey_geographic_choice_outside" CHECK ("outside" = ("code" is null))
);
ALTER TABLE "conversation" ADD COLUMN "share_when_closed" boolean DEFAULT true NOT NULL;
ALTER TABLE "notification" ADD COLUMN "follow_up_conversation_id" integer;
ALTER TABLE "polis_conversation_config" ADD COLUMN "analysis_invalidation_generation" integer;
ALTER TABLE "ranking_conversation_stats_snapshot" ADD COLUMN "survey_captured" boolean DEFAULT false NOT NULL;
ALTER TABLE "survey_aggregate_option" ADD COLUMN "option_content_id" integer;
ALTER TABLE "survey_aggregate_snapshot" ADD COLUMN "ranking_stats_snapshot_id" integer;
ALTER TABLE "survey_answer" ADD COLUMN "project_id" integer;
ALTER TABLE "survey_choice_capture" ADD COLUMN "ranking_input_snapshot_id" uuid;
ALTER TABLE "survey_config" ADD COLUMN "project_id" integer;
ALTER TABLE "survey_question_option" ADD COLUMN "project_option_id" uuid;
ALTER TABLE "survey_question" ADD COLUMN "project_id" integer;
ALTER TABLE "survey_question" ADD COLUMN "project_question_id" uuid;
ALTER TABLE "survey_response" ADD COLUMN "project_id" integer;
ALTER TABLE "survey_config" ALTER COLUMN "conversation_id" DROP NOT NULL;
ALTER TABLE "survey_question_option" ALTER COLUMN "display_order" SET DATA TYPE integer USING "display_order"::integer;
ALTER TABLE "survey_response" ALTER COLUMN "conversation_id" DROP NOT NULL;
ALTER TABLE "survey_answer" ALTER COLUMN "conversation_id" DROP NOT NULL;
ALTER TABLE "survey_question" ALTER COLUMN "conversation_id" DROP NOT NULL;
ALTER TABLE "survey_aggregate_snapshot" ALTER COLUMN "analysis_snapshot_id" DROP NOT NULL;
ALTER TABLE "survey_aggregate_snapshot" ADD CONSTRAINT "survey_aggregate_ranking_stats_unique" UNIQUE("ranking_stats_snapshot_id");
ALTER TABLE "survey_config" ADD CONSTRAINT "survey_config_id_project_unique" UNIQUE("id","project_id");
ALTER TABLE "survey_question" ADD CONSTRAINT "survey_question_id_project_unique" UNIQUE("id","project_id");
ALTER TABLE "survey_question" ADD CONSTRAINT "survey_question_project_identity_key" UNIQUE("project_id","project_question_id");
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_project_participant_unique" UNIQUE("project_id","participant_id");
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_id_project_unique" UNIQUE("id","project_id");
CREATE INDEX "geographic_area_level_idx" ON "geographic_area" ("edition","level","name");
CREATE INDEX "geographic_area_ancestors_idx" ON "geographic_area" USING gin ("ancestors");
CREATE INDEX "geographic_area_search_idx" ON "geographic_area" USING gin ("search" gin_trgm_ops);
CREATE INDEX "survey_choice_capture_ranking_idx" ON "survey_choice_capture" ("ranking_input_snapshot_id") WHERE ("ranking_input_snapshot_id" is not null);
CREATE UNIQUE INDEX "survey_config_active_project_uidx" ON "survey_config" ("project_id") WHERE ((("project_id" is not null)) and (("deleted_at" is null)));
CREATE INDEX "survey_config_project_history_idx" ON "survey_config" ("project_id","id") WHERE ("project_id" is not null);
CREATE INDEX "survey_geographic_choice_option_idx" ON "survey_geographic_choice" ("option_id");
CREATE UNIQUE INDEX "survey_question_option_project_identity_uidx" ON "survey_question_option" ("survey_question_id","project_option_id") WHERE ("project_option_id" is not null);
ALTER TABLE "geographic_area" ADD CONSTRAINT "geographic_area_edition_geographic_dataset_edition_fkey" FOREIGN KEY ("edition") REFERENCES "geographic_dataset"("edition");
ALTER TABLE "notification" ADD CONSTRAINT "notification_follow_up_conversation_id_conversation_id_fkey" FOREIGN KEY ("follow_up_conversation_id") REFERENCES "conversation"("id") ON DELETE CASCADE;
ALTER TABLE "survey_aggregate_option" ADD CONSTRAINT "survey_aggregate_option_m9Wo7P7P9f6y_fkey" FOREIGN KEY ("option_content_id") REFERENCES "survey_question_option_content"("id");
ALTER TABLE "survey_aggregate_snapshot" ADD CONSTRAINT "survey_aggregate_ranking_stats_fk" FOREIGN KEY ("ranking_stats_snapshot_id","conversation_id") REFERENCES "ranking_conversation_stats_snapshot"("id","conversation_id");
ALTER TABLE "survey_answer" ADD CONSTRAINT "survey_answer_response_project_fk" FOREIGN KEY ("survey_response_id","project_id") REFERENCES "survey_response"("id","project_id");
ALTER TABLE "survey_answer" ADD CONSTRAINT "survey_answer_question_project_fk" FOREIGN KEY ("survey_question_id","project_id") REFERENCES "survey_question"("id","project_id");
ALTER TABLE "survey_choice_capture_source" ADD CONSTRAINT "survey_choice_capture_source_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");
ALTER TABLE "survey_choice_capture" ADD CONSTRAINT "survey_choice_capture_ranking_input_fk" FOREIGN KEY ("ranking_input_snapshot_id","conversation_id") REFERENCES "ranking_input_snapshot"("id","conversation_id");
ALTER TABLE "survey_config" ADD CONSTRAINT "survey_config_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_EmNKBsNnzLKS_fkey" FOREIGN KEY ("option_id") REFERENCES "survey_question_option"("id");
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_crkQqTkFvMiV_fkey" FOREIGN KEY ("question_content_id") REFERENCES "survey_question_content"("id");
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_W0IFJhQZbkWV_fkey" FOREIGN KEY ("edition") REFERENCES "geographic_dataset"("edition");
ALTER TABLE "survey_geographic_choice" ADD CONSTRAINT "survey_geographic_choice_area_fk" FOREIGN KEY ("edition","code") REFERENCES "geographic_area"("edition","code");
ALTER TABLE "survey_question" ADD CONSTRAINT "survey_question_config_project_fk" FOREIGN KEY ("survey_config_id","project_id") REFERENCES "survey_config"("id","project_id");
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");
ALTER TABLE "conversation_draft" ADD CONSTRAINT "conversation_draft_single_source_check" CHECK (((("content"->>'sourceDraftSlugId' is null)) or (("content"->>'linkedConversation' is null))));
ALTER TABLE "conversation_draft" ADD CONSTRAINT "conversation_draft_visibility_check" CHECK ("content"->>'communityResultsVisibility' in ('everyone', 'while_closed', 'facilitators_only'));
ALTER TABLE "conversation_draft" ADD CONSTRAINT "conversation_draft_qv_visibility_check" CHECK (NOT ("content" @> '{"prioritizationType":"qv","communityResultsVisibility":"everyone"}'::jsonb));
ALTER TABLE "gathering_field" ADD CONSTRAINT "gathering_field_label_check" CHECK ("label" ~ '[^[:space:]]');
ALTER TABLE "notification" ADD CONSTRAINT "notification_follow_up_target" CHECK (("notification_type"::text = 'follow_up_published') = (("follow_up_conversation_id" is not null)));
ALTER TABLE "polis_conversation_config" ADD CONSTRAINT "polis_analysis_invalidation_generation_check" CHECK ((("analysis_invalidation_generation" >= 0) and ("analysis_invalidation_generation" <= "analysis_data_generation")));
ALTER TABLE "polis_conversation_config" ADD CONSTRAINT "polis_preferred_opinion_group_count_max_check" CHECK ("preferred_opinion_group_count" <= 6);
ALTER TABLE "survey_aggregate_snapshot" ADD CONSTRAINT "survey_aggregate_snapshot_one_result" CHECK (("analysis_snapshot_id" is null) <> ("ranking_stats_snapshot_id" is null));
ALTER TABLE "survey_answer" ADD CONSTRAINT "survey_answer_owner" CHECK (("project_id" is null) <> ("conversation_id" is null));
ALTER TABLE "survey_config" ADD CONSTRAINT "survey_config_owner" CHECK (("project_id" is null) <> ("conversation_id" is null));
ALTER TABLE "survey_question" ADD CONSTRAINT "survey_question_owner" CHECK (((("project_id" is null) <> ("conversation_id" is null)) and (("project_id" is null) = ("project_question_id" is null))));
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_owner" CHECK (("project_id" is null) <> ("conversation_id" is null));
ALTER TABLE "survey_choice_capture" DROP CONSTRAINT "survey_choice_capture_one_input", ADD CONSTRAINT "survey_choice_capture_one_input" CHECK (num_nonnulls("mapping_input_snapshot_id", "qv_input_snapshot_id", "ranking_input_snapshot_id") = 1);
