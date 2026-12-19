import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
import type { ProjectAttributionRole } from "$logic/agora/project-attribution.js";
import type { CreateProjectInput } from "$logic/agora/project-creation.js";

import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
import type { ProjectBannerGradient } from "../../../../../shared/src/types/project.js";

export interface ParticipantProject {
  projectSlug: string;
  projectTitle: string;
  headerBackgroundImageSrc?: string;
  bannerGradient?: ProjectBannerGradient;
  authentication: CreateProjectInput["authentication"];
  emailUpdates?: CreateProjectInput["emailUpdates"];
  survey?: ProjectSurvey;
  credits: {
    name: string;
    organizationSlug?: string;
    image?: string;
    tone?: "coral" | "primary";
    initials?: string;
    role?: ProjectAttributionRole;
  }[];
}

/** A linked round cannot make its source responses public. Older
 * publications without a source visibility snapshot stay private. */
export function gatheringResponsesArePublic({
  responseVisibility,
  linkedSourceId,
  source,
}: {
  responseVisibility: "everyone" | "facilitators";
  linkedSourceId: string | undefined;
  source:
    Pick<LinkedConversationSource, "id" | "responseVisibility"> | undefined;
}) {
  return (
    responseVisibility === "everyone" &&
    (linkedSourceId === undefined ||
      (source?.id === linkedSourceId &&
        source.responseVisibility === "everyone"))
  );
}
