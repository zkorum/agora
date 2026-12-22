import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
import type { LinkedConversation } from "./linked-conversation.js";
import type { RankingConfig } from "./plural-voting.js";
import type { PrioritizationMethod } from "./prioritization-method.js";
import type { CreateProjectInput } from "./project-creation.js";

export type ResultInputMode = "closing" | "live";

/** Staged editor values used to construct a participant-visible practice activity. */
export interface ConversationEditorSettings {
  title: string;
  description: string;
  linkedConversation?: LinkedConversation;
  settings?: {
    shareWhenClosed?: boolean;
    authentication?: ParticipationMode;
    activitySurvey?: ProjectSurvey;
    emailUpdates?: CreateProjectInput["emailUpdates"];
  };
  participation:
    | {
        kind: "polis";
        allowNewOpinions: boolean;
        votingPresentation: "list" | "one_at_a_time";
      }
    | {
        kind: "prioritizing";
        method?: PrioritizationMethod;
        allowParticipantStatements: boolean;
        allowOpposition: boolean;
        rankingConfig?: RankingConfig;
      }
    | {
        kind: "gathering";
        gatheringMode: "new" | "amend";
        allowNewResponses: boolean;
        responseVisibility: "everyone" | "facilitators";
      };
}
