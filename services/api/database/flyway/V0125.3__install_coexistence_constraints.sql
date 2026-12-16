-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.
-- Do not resume affected writers between these versioned phases.
-- Staged from the generated draft/prepared contracts; no database is changed by staging.

SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';

ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_slug_id_present" CHECK ("slug_id" IS NOT NULL) NOT VALID;
--> statement-breakpoint
ALTER TABLE "organization_membership" ADD CONSTRAINT "organization_membership_slug_id_present" CHECK ("slug_id" IS NOT NULL) NOT VALID;
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_slug_id_present" CHECK ("slug_id" IS NOT NULL) NOT VALID;
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ADD CONSTRAINT "project_organization_attribution_slug_id_present" CHECK ("slug_id" IS NOT NULL) NOT VALID;
--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_slug_id_present" CHECK ("slug_id" IS NOT NULL) NOT VALID;
--> statement-breakpoint
DROP INDEX "conversation_export_artifact_shared_unique";
--> statement-breakpoint
ALTER INDEX "conversation_export_artifact_shared_unique__v0125" RENAME TO "conversation_export_artifact_shared_unique";
--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_polis_config_unique" UNIQUE USING INDEX "conversation_polis_config_unique";
--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_ranking_config_unique" UNIQUE USING INDEX "conversation_ranking_config_unique";
--> statement-breakpoint
ALTER TABLE "opinion_content" ADD CONSTRAINT "opinion_content_id_opinion_unique" UNIQUE USING INDEX "opinion_content_id_opinion_unique";
--> statement-breakpoint
ALTER TABLE "opinion" ADD CONSTRAINT "opinion_id_conversation_unique" UNIQUE USING INDEX "opinion_id_conversation_unique";
--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_slug_id_key" UNIQUE USING INDEX "conversation_email_update_slug_id_key";
--> statement-breakpoint
ALTER TABLE "organization_membership" ADD CONSTRAINT "organization_membership_slug_id_key" UNIQUE USING INDEX "organization_membership_slug_id_key";
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_slug_id_key" UNIQUE USING INDEX "organization_slug_id_key";
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ADD CONSTRAINT "project_organization_attribution_slug_id_key" UNIQUE USING INDEX "project_organization_attribution_slug_id_key";
--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_slug_id_key" UNIQUE USING INDEX "project_slug_id_key";
--> statement-breakpoint
ALTER TABLE "abuse_report_evidence" ADD CONSTRAINT "abuse_report_evidence_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report_evidence" ADD CONSTRAINT "abuse_report_evidence_media_asset_id_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_asset"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report_action" ADD CONSTRAINT "abuse_report_action_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report_action" ADD CONSTRAINT "abuse_report_action_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report_request" ADD CONSTRAINT "abuse_report_request_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report_site_review" ADD CONSTRAINT "abuse_report_site_review_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_reporter_user_id_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_opinion_id_opinion_id_fkey" FOREIGN KEY ("opinion_id") REFERENCES "opinion"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_response_id_gathering_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "gathering_response"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_item_id_ranking_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "ranking_item"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");
--> statement-breakpoint
ALTER TABLE "abuse_report" ADD CONSTRAINT "abuse_report_reported_user_id_user_id_fkey" FOREIGN KEY ("reported_user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "account_purge_task" ADD CONSTRAINT "account_purge_task_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "activity_survey_save" ADD CONSTRAINT "activity_survey_save_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");
--> statement-breakpoint
ALTER TABLE "activity_survey_save" ADD CONSTRAINT "activity_survey_save_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" ADD CONSTRAINT "email_update_attempt_recipient_fk" FOREIGN KEY ("recipient_id") REFERENCES "conversation_email_update_recipient"("id") NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_mCIgKIb8fgVj_fkey" FOREIGN KEY ("authorizing_organization_id") REFERENCES "organization"("id") NOT VALID;
--> statement-breakpoint
ALTER TABLE "facilitator_report_review" ADD CONSTRAINT "facilitator_report_review_report_id_abuse_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "abuse_report"("id");
--> statement-breakpoint
ALTER TABLE "facilitator_report_review" ADD CONSTRAINT "facilitator_report_review_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "gathering_response_submission_answer" ADD CONSTRAINT "gathering_submission_answer_submission_fk" FOREIGN KEY ("config_id","submission_id") REFERENCES "gathering_response_submission"("config_id","id");
--> statement-breakpoint
ALTER TABLE "gathering_response_submission_answer" ADD CONSTRAINT "gathering_submission_answer_field_fk" FOREIGN KEY ("config_id","field_id") REFERENCES "gathering_field"("config_id","id");
--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_config_fk" FOREIGN KEY ("conversation_id","config_id") REFERENCES "conversation"("id","gathering_config_id");
--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_target_fk" FOREIGN KEY ("config_id","response_id") REFERENCES "gathering_response"("config_id","id");
--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_base_fk" FOREIGN KEY ("response_id","base_content_id") REFERENCES "gathering_response_content"("response_id","id");
--> statement-breakpoint
ALTER TABLE "gathering_response_submission" ADD CONSTRAINT "gathering_response_submission_published_fk" FOREIGN KEY ("response_id","published_content_id") REFERENCES "gathering_response_content"("response_id","id");
--> statement-breakpoint
ALTER TABLE "guest_sign_in" ADD CONSTRAINT "guest_sign_in_did_write_device_did_write_fkey" FOREIGN KEY ("did_write") REFERENCES "device"("did_write");
--> statement-breakpoint
ALTER TABLE "guest_sign_in" ADD CONSTRAINT "guest_sign_in_guest_user_id_user_id_fkey" FOREIGN KEY ("guest_user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "guest_sign_in" ADD CONSTRAINT "guest_sign_in_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "mapping_setup_save" ADD CONSTRAINT "mapping_setup_save_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");
--> statement-breakpoint
ALTER TABLE "mapping_setup_save" ADD CONSTRAINT "mapping_setup_save_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_uploaded_by_user_id_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");
--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");
--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_m4TB81fWfGiV_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id");
--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_DiwK6inFlMLP_fkey" FOREIGN KEY ("opinion_submission_id") REFERENCES "opinion_submission"("id");
--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_n2XgFpXo987R_fkey" FOREIGN KEY ("prioritization_item_submission_id") REFERENCES "prioritization_item_submission"("id");
--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_TVfmh657b0Av_fkey" FOREIGN KEY ("gathering_response_submission_id") REFERENCES "gathering_response_submission"("id");
--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_JzE4uERAP5jh_fkey" FOREIGN KEY ("opinion_content_id") REFERENCES "opinion_content"("id");
--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_GU4xpx6UO8Bl_fkey" FOREIGN KEY ("ranking_item_content_id") REFERENCES "ranking_item_content"("id");
--> statement-breakpoint
ALTER TABLE "notification_contribution_decision" ADD CONSTRAINT "notification_contribution_decision_izb3GFNfdbgt_fkey" FOREIGN KEY ("gathering_response_content_id") REFERENCES "gathering_response_content"("id");
--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_polis_fk" FOREIGN KEY ("conversation_id","polis_config_id") REFERENCES "conversation"("id","polis_config_id");
--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_target_fk" FOREIGN KEY ("opinion_id","conversation_id") REFERENCES "opinion"("id","conversation_id");
--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_base_fk" FOREIGN KEY ("base_content_id","opinion_id") REFERENCES "opinion_content"("id","opinion_id");
--> statement-breakpoint
ALTER TABLE "opinion_submission" ADD CONSTRAINT "opinion_submission_published_fk" FOREIGN KEY ("published_content_id","opinion_id") REFERENCES "opinion_content"("id","opinion_id");
--> statement-breakpoint
ALTER TABLE "organization_handle" ADD CONSTRAINT "organization_handle_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");
--> statement-breakpoint
ALTER TABLE "organization_invitation_email_attempt" ADD CONSTRAINT "organization_invitation_email_attempt_HuaFikXON2fi_fkey" FOREIGN KEY ("invitation_id") REFERENCES "organization_invitation"("id");
--> statement-breakpoint
ALTER TABLE "organization_invitation_email_feedback" ADD CONSTRAINT "organization_invitation_email_feedback_RAmbA7K0c23j_fkey" FOREIGN KEY ("attempt_id") REFERENCES "organization_invitation_email_attempt"("id");
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_tlk8ZNldsHQU_fkey" FOREIGN KEY ("inviting_ownership_id") REFERENCES "project_organization_ownership"("id");
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_VbEKelAwyrNv_fkey" FOREIGN KEY ("accepted_ownership_id") REFERENCES "project_organization_ownership"("id");
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_resolved_by_user_id_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "organization_localization" ADD CONSTRAINT "organization_localization_VOANdA5M2ChF_fkey" FOREIGN KEY ("logo_media_asset_id") REFERENCES "media_asset"("id") NOT VALID;
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_logo_media_asset_id_media_asset_id_fkey" FOREIGN KEY ("logo_media_asset_id") REFERENCES "media_asset"("id") NOT VALID;
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_cover_media_asset_id_media_asset_id_fkey" FOREIGN KEY ("cover_media_asset_id") REFERENCES "media_asset"("id") NOT VALID;
--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_config_fk" FOREIGN KEY ("conversation_id","ranking_config_id") REFERENCES "conversation"("id","ranking_config_id");
--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_target_fk" FOREIGN KEY ("ranking_item_id","conversation_id") REFERENCES "ranking_item"("id","conversation_id");
--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_base_fk" FOREIGN KEY ("base_content_id","ranking_item_id") REFERENCES "ranking_item_content"("id","ranking_item_id");
--> statement-breakpoint
ALTER TABLE "prioritization_item_submission" ADD CONSTRAINT "prioritization_item_submission_published_fk" FOREIGN KEY ("published_content_id","ranking_item_id") REFERENCES "ranking_item_content"("id","ranking_item_id");
--> statement-breakpoint
ALTER TABLE "project_content" ADD CONSTRAINT "project_content_banner_media_asset_id_media_asset_id_fkey" FOREIGN KEY ("banner_media_asset_id") REFERENCES "media_asset"("id") NOT VALID;
--> statement-breakpoint
ALTER TABLE "project_conversation_order" ADD CONSTRAINT "project_conversation_order_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "project_conversation_position" ADD CONSTRAINT "project_conversation_position_0Yt52xocn6i3_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "project_conversation_position" ADD CONSTRAINT "project_conversation_position_rmJW5PZN6mNA_fkey" FOREIGN KEY ("project_id") REFERENCES "project_conversation_order"("project_id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "project_external_organization" ADD CONSTRAINT "project_external_organization_uceF6fgB8MNN_fkey" FOREIGN KEY ("logo_media_asset_id") REFERENCES "media_asset"("id") NOT VALID;
--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");
--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_xIhIkfEl79oG_fkey" FOREIGN KEY ("inviting_organization_id") REFERENCES "organization"("id");
--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_b70QoQaPOz2R_fkey" FOREIGN KEY ("target_organization_id") REFERENCES "organization"("id");
--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_resolved_by_user_id_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "project_ownership_invitation" ADD CONSTRAINT "project_ownership_invitation_TOTotXV4FFVT_fkey" FOREIGN KEY ("accepted_ownership_id") REFERENCES "project_organization_ownership"("id");
--> statement-breakpoint
ALTER TABLE "project_public_slug" ADD CONSTRAINT "project_public_slug_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");
--> statement-breakpoint
ALTER TABLE "signup_outcome" ADD CONSTRAINT "signup_outcome_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "signup_outcome" ADD CONSTRAINT "signup_outcome_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");
--> statement-breakpoint
ALTER TABLE "signup_outcome" ADD CONSTRAINT "signup_outcome_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");
--> statement-breakpoint
ALTER TABLE "conversation_draft" ADD CONSTRAINT "conversation_draft_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$');
--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" ADD CONSTRAINT "email_update_attempt_destination_check" CHECK (((((("email_credential_id" is not null)) and (("email_snapshot" is not null)))) or (((("email_credential_id" is null)) and (("email_snapshot" is null)) and (("finished_at" is not null)))))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ADD CONSTRAINT "email_update_recipient_destination_check" CHECK (((((("user_id" is not null)) and (("materialized_email_credential_id" is not null)) and (("materialized_email_snapshot" is not null)) and (("display_language" is not null)))) or (((("user_id" is null)) and (("materialized_email_credential_id" is null)) and (("materialized_email_snapshot" is null)) and (("display_language" is null)) and ("status" in ('provider_accepted', 'skipped', 'permanent_failed', 'unknown')))))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation_email_update" ADD CONSTRAINT "conversation_email_update_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$') NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_complaint_suppression" ADD CONSTRAINT "conversation_email_update_complaint_user_check" CHECK ("user_purged" = (("user_id" is null))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation_export_artifact" ADD CONSTRAINT "conversation_export_artifact_detached_check" CHECK ((("subject_purged" = false) or (((("subject_user_id" is null)) and (("s3_key" is null)) and ("status" in ('completed', 'failed')))))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation_export_request" ADD CONSTRAINT "conversation_export_request_requester_check" CHECK (((("user_id" is not null)) or (((("deleted_at" is not null)) and ("status" <> 'processing'))))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_community_results_visibility_check" CHECK ("community_results_visibility" in ('everyone', 'while_closed', 'facilitators_only')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_qv_community_results_visibility_check" CHECK (((("prioritization_type" is null)) or ("prioritization_type" <> 'qv') or ("community_results_visibility" <> 'everyone'))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "event_ticket" ADD CONSTRAINT "event_ticket_account_check" CHECK (((("user_id" is not null)) or ("is_deleted" = true))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$');
--> statement-breakpoint
ALTER TABLE "organization_invitation" ADD CONSTRAINT "organization_invitation_purpose_check" CHECK (((((("inviting_ownership_id" is null)) and (("role" is not null)) and (("resolved_by_user_id" is null)))) or (((("inviting_ownership_id" is not null)) and (("role" is null)) and ("recipient_purged" = false)))));
--> statement-breakpoint
ALTER TABLE "organization_membership" ADD CONSTRAINT "organization_membership_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$') NOT VALID;
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$') NOT VALID;
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_provisioning_origin_check" CHECK ((("auto_provisioned_user_purged" = false) or (("auto_provisioned_for_user_id" is null)))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "project_organization_attribution" ADD CONSTRAINT "project_organization_attribution_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{22}$') NOT VALID;
--> statement-breakpoint
ALTER TABLE "project_survey_question_identity" ADD CONSTRAINT "project_survey_question_slug_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{8}$');
--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_slug_id_format" CHECK ("slug_id" ~ '^[A-Za-z0-9_-]{7}$') NOT VALID;
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_account_deletion_check" CHECK (((((("deletion_requested_at" is null)) and (("purge_started_at" is null)))) or (((("deletion_reason" is not null)) and ("deletion_reason" = 'account_deletion') and (("deletion_requested_at" is not null)) and (isfinite("deletion_requested_at")) and (((("purge_started_at" is null)) or (((isfinite("purge_started_at")) and ("purge_started_at" >= "deletion_requested_at"))))))))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_scope_safety_block" DROP CONSTRAINT "conversation_email_update_safety_target_check", ADD CONSTRAINT "conversation_email_update_safety_target_check" CHECK (((num_nonnulls("organization_id", "project_id", "conversation_id", "facilitator_user_id") + "facilitator_purged"::integer = 1) and ((((("target_kind" = 'organization') and (("organization_id" is not null)))) or ((("target_kind" = 'project') and (("project_id" is not null)))) or ((("target_kind" = 'conversation') and (("conversation_id" is not null)))) or ((("target_kind" = 'facilitator') and (((("facilitator_user_id" is not null)) or ("facilitator_purged" = true))))))))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "organization_invitation" DROP CONSTRAINT "organization_invitation_state_check", ADD CONSTRAINT "organization_invitation_state_check" CHECK ((((("status" = 'pending') and ("recipient_purged" = false) and (("recipient_email" is not null)) and (("accepted_email_id" is null)) and (("accepted_membership_id" is null)) and (("accepted_ownership_id" is null)) and (("resolved_by_user_id" is null)))) or ((("status" = 'accepted') and (("recipient_email" is null)) and (("inviting_ownership_id" is null)) and (("accepted_ownership_id" is null)) and ("recipient_purged" = (("accepted_email_id" is null))) and ("recipient_purged" = (("accepted_membership_id" is null))))) or ((("status" = 'accepted') and (("inviting_ownership_id" is not null)) and (("accepted_ownership_id" is not null)) and ("inviting_ownership_id" <> "accepted_ownership_id") and (("recipient_email" is null)) and (("accepted_email_id" is null)) and (("accepted_membership_id" is null)))) or ((("status" in ('declined', 'revoked', 'expired')) and ("recipient_purged" = false) and (("accepted_ownership_id" is null)) and (("recipient_email" is null)) and (("accepted_email_id" is null)) and (("accepted_membership_id" is null))))));
--> statement-breakpoint
ALTER TABLE "event_ticket" ALTER COLUMN "user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_export_request" ALTER COLUMN "user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" ALTER COLUMN "email_credential_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_delivery_attempt" ALTER COLUMN "email_snapshot" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ALTER COLUMN "user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ALTER COLUMN "materialized_email_credential_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ALTER COLUMN "materialized_email_snapshot" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_recipient" ALTER COLUMN "display_language" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update" ALTER COLUMN "authorizing_premium_feature_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_complaint_suppression" ALTER COLUMN "user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversation_email_update_user_conversation_preference" ALTER COLUMN "enabled" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_invitation" ALTER COLUMN "role" DROP NOT NULL;
