ALTER TABLE "media_asset" ADD COLUMN "imported_from_legacy" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "display_variants" text[];--> statement-breakpoint
ALTER TABLE "project_content_banner_localization" ADD COLUMN "banner_media_asset_id" integer;--> statement-breakpoint
ALTER TABLE "project_external_organization_localization" ADD COLUMN "logo_media_asset_id" integer;--> statement-breakpoint
CREATE INDEX "project_banner_localization_media_idx" ON "project_content_banner_localization" ("banner_media_asset_id") WHERE ("banner_media_asset_id" is not null);--> statement-breakpoint
CREATE INDEX "project_external_org_loc_media_idx" ON "project_external_organization_localization" ("logo_media_asset_id") WHERE ("logo_media_asset_id" is not null);--> statement-breakpoint
ALTER TABLE "project_content_banner_localization" ADD CONSTRAINT "project_content_banner_localization_K6lyY9Uzsq9v_fkey" FOREIGN KEY ("banner_media_asset_id") REFERENCES "media_asset"("id");--> statement-breakpoint
ALTER TABLE "project_external_organization_localization" ADD CONSTRAINT "project_external_organization_localization_XWvEaokC7sOP_fkey" FOREIGN KEY ("logo_media_asset_id") REFERENCES "media_asset"("id");--> statement-breakpoint
ALTER TABLE "media_asset" DROP CONSTRAINT "media_asset_uploader_check", ADD CONSTRAINT "media_asset_uploader_check" CHECK ((((("imported_from_legacy" = false) and ("uploader_purged" = (("uploaded_by_user_id" is null))))) or ((("imported_from_legacy" = true) and (("uploaded_by_user_id" is null)) and ("uploader_purged" = false)))));