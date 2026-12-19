ALTER TYPE "notification_type_enum" ADD VALUE 'participant_moderation';--> statement-breakpoint
CREATE TABLE "participant_moderation" (
	"decision_slug_id" uuid PRIMARY KEY,
	"project_id" integer NOT NULL,
	"conversation_id" integer NOT NULL,
	"project_wide" boolean NOT NULL,
	"user_id" uuid,
	"moderator_id" uuid,
	"restriction" text,
	"moved_count" integer NOT NULL,
	"reason" "moderation_reason_enum" NOT NULL,
	"explanation" text NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"notification_id" integer UNIQUE,
	"lifted_at" timestamp(3),
	"lifted_by" uuid,
	"lift_slug_id" uuid UNIQUE,
	"lift_notification_id" integer UNIQUE,
	CONSTRAINT "participant_moderation_action" CHECK (((((("restriction" is null)) and ("moved_count" > 0) and (("lifted_at" is null)))) or (((("restriction" is not null)) and ("restriction" in ('all', 'contributions')))))),
	CONSTRAINT "participant_moderation_lift" CHECK (((((("lifted_at" is null)) and (("lift_slug_id" is null)))) or (((("lifted_at" is not null)) and (("lift_slug_id" is not null))))))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "participant_moderation_active_activity" ON "participant_moderation" ("user_id","conversation_id") WHERE (("project_wide" = false) and (("lifted_at" is null)) and (("restriction" is not null)));--> statement-breakpoint
CREATE UNIQUE INDEX "participant_moderation_active_project" ON "participant_moderation" ("user_id","project_id") WHERE (("project_wide" = true) and (("lifted_at" is null)) and (("restriction" is not null)));--> statement-breakpoint
CREATE INDEX "participant_moderation_project" ON "participant_moderation" ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "participant_moderation_user" ON "participant_moderation" ("user_id");--> statement-breakpoint
CREATE INDEX "participant_moderation_moderator" ON "participant_moderation" ("moderator_id");--> statement-breakpoint
CREATE INDEX "participant_moderation_lifted_by" ON "participant_moderation" ("lifted_by");--> statement-breakpoint
ALTER TABLE "participant_moderation" ADD CONSTRAINT "participant_moderation_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id");--> statement-breakpoint
ALTER TABLE "participant_moderation" ADD CONSTRAINT "participant_moderation_conversation_id_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id");--> statement-breakpoint
ALTER TABLE "participant_moderation" ADD CONSTRAINT "participant_moderation_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "participant_moderation" ADD CONSTRAINT "participant_moderation_moderator_id_user_id_fkey" FOREIGN KEY ("moderator_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "participant_moderation" ADD CONSTRAINT "participant_moderation_notification_id_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "participant_moderation" ADD CONSTRAINT "participant_moderation_lifted_by_user_id_fkey" FOREIGN KEY ("lifted_by") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "participant_moderation" ADD CONSTRAINT "participant_moderation_6g6sifiAKsow_fkey" FOREIGN KEY ("lift_notification_id") REFERENCES "notification"("id") ON DELETE SET NULL;