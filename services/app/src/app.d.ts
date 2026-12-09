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
    // interface Locals {}
    interface PageData {
      seo?: SeoData;
      requiredIdentity?: "registered" | "known-device" | "workspace-account";
    }
    interface PageState {
      accountSettingsPrevious?: string;
      accountSettingsBase?: string;
      /** Opaque, in-memory verification visit. Never put the phone or code here. */
      accountPhoneCode?: string;
      /** Expected previous entry after a same-tab push into Email updates. */
      emailUpdatePrevious?: string;
      /** Previous same-tab entry when following a link into an activity's analysis. */
      activityAnalysisPrevious?: string;
      organizationOrigin?: OrganizationOrigin;
      exploreOrigin?: ExploreOrigin;
      exploreShelf?: ExploreShelfVisit;
      exploreLandingTop?: number;
      participantSurveyVisit?: { token: string; action?: string };
      prioritizationGuidePath?: string;
    }
    // interface Platform {}
  }
}

export {};
