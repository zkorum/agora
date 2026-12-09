import type { ParticipantProject } from "./participant-project.js";

/** Public directory fields only; neither membership nor administrative ownership is a credit. */
export interface ExploreOrganization {
  organizationSlug: string;
  name: string;
  initials: string;
  about?: string;
  website?: string;
  image?: string;
  /** Session-local previews. Never included in portable project credits. */
  logoFile?: File;
  coverFile?: File;
  tone?: ParticipantProject["credits"][number]["tone"];
}

export interface ExploreProject {
  project: ParticipantProject;
  createdAt: string;
  /** Distinct contributors across all the project's activities in the trailing seven days. */
  weeklyParticipantCount: number | undefined;
  activityCount: number;
}
