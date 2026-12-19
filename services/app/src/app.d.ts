// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { OrganizationOrigin } from "#lib/components/agora/organization-navigation.js";
import type { SeoData } from "#lib/seo.js";
import type {
  ExploreOrigin,
  ExploreShelfVisit,
} from "$logic/agora/participant-paths.js";

declare global {
  namespace App {
    // interface Error {}
    interface Locals {
      publicDocument?: boolean;
      documentStatus?: 404 | 503;
    }
    interface PageData {
      seo?: SeoData;
      shareImage?: string;
      requiredIdentity?: "registered" | "known-device";
    }
    interface PageState {
      /** Opaque visit token only. Form data stays in the mounted dialog. */
      dialogVisit?: string;
      /** Live onboarding markers are meaningful only to the mounted visit. */
      participationVisit?: string;
      participationCode?: string;
      surveyVisit?: string;
      /** Opaque row token resolved only by the originating account's inbox. */
      notificationExport?: string;
      /** Actual localized workspace entry behind this in-app push. */
      previousScreen?: OrganizationOrigin;
      /** Section underneath a routed settings dialog. */
      accountSettingsPrevious?: string;
      accountSettingsBase?: string;
      /** Opaque, in-memory verification visit. Never put the phone or code here. */
      accountPhoneCode?: string;
      /** Previous same-tab entry when following a link into an activity's analysis. */
      activityAnalysisPrevious?: string;
      organizationOrigin?: OrganizationOrigin;
      /** Opaque keys into the current account's in-memory destinations. */
      previousInvitation?: string;
      historyTarget?: string;
      exploreOrigin?: ExploreOrigin;
      exploreShelf?: ExploreShelfVisit;
      exploreLandingTop?: number;
      prioritizationGuidePath?: string;
    }
    // interface Platform {}
  }
}

export {};
