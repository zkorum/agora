import type { ContentAuthor } from "$logic/agora/content-author.js";
import type { AnsweredGatheringField } from "$logic/agora/gathering-format.js";
import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
import type {
  PolisAnalysis,
  PolisAnalysisSnapshot,
} from "$logic/agora/polis-analysis.js";
import type {
  ComparisonAnalysis,
  ComparisonAnalysisSnapshot,
  PrioritizationAnalysis,
  PrioritizationAnalysisItem,
} from "$logic/agora/prioritization-analysis.js";
import type { WorkspaceProject } from "$logic/agora/project-creation.js";
import type { QvAllocationRow } from "$logic/agora/qv-allocation.js";
import type {
  StatementIdentity,
  SubmittedStatementIdentity,
} from "$logic/agora/statement-identity.js";
import type {
  OpinionVoteBreakdown,
  QvBallotMode,
  WorkspaceAccountControls,
} from "$ui/agora/view-types.js";
import type { SelectItem } from "$ui/shared/view-types.js";

import type { NormalizedUserRichText } from "../../../../../shared/src/richText.js";
import type { ParticipantComparisonFilter } from "./participant-comparison-filter.js";
import type { ParticipantOpinionFilter } from "./participant-opinion-filter.js";

export type ParticipantStatementFilter =
  ParticipantOpinionFilter | ParticipantComparisonFilter;

export type ParticipantActivityTab = "participate" | "analysis";
export type GatheringAnalysisSection = "responses" | "me" | "survey";

export interface ParticipantBallotFilters {
  opinion: ParticipantOpinionFilter;
  comparison: ParticipantComparisonFilter;
}

export interface StatementComposerHandle {
  begin(): void;
  isOpen(): boolean;
  requestClose(afterClose?: () => void): void;
}

export type OpenEmailUpdates = (view: "new" | "sent") => void;

export type DeletionDialogSubject =
  | { kind: "project"; project: WorkspaceProject }
  | {
      kind: "conversation";
      projectSlug: string;
      conversation: Pick<LinkedConversationSource, "id" | "title" | "status">;
    };

export interface ComparisonVotingHandle {
  getPersonalRanking(): readonly PrioritizationAnalysisItem[] | undefined;
}

export interface ParticipantStatementControls {
  items: readonly SelectItem<ParticipantStatementFilter>[];
  value: ParticipantStatementFilter;
  onfilter: (value: ParticipantStatementFilter) => void;
  add?: {
    disabled?: boolean;
    busy?: boolean;
    open: (trigger: HTMLButtonElement) => void;
  };
}

export type LocalStatementSubmission = NormalizedUserRichText & {
  id: string;
  identity: SubmittedStatementIdentity;
  edited?: boolean;
};

/** Read the mounted report's own selection, including its held live frame.
 * Unmounting releases the reader; the bar then uses current activity counts. */
export type ReadReportFrame = () =>
  PolisAnalysisSnapshot | ComparisonAnalysisSnapshot;
export type ObserveReportFrame = (read: ReadReportFrame) => () => void;

/** Knowing the method is enough to render the ranking sections, not a community frame. */
export type PrioritizationReport =
  PrioritizationAnalysis | Pick<ComparisonAnalysis, "method">;
export type ParticipantActivityReport =
  | {
      kind: "polis";
      data: PolisAnalysis | undefined;
      preferredOpinionGroupCount?: number;
    }
  | { kind: "prioritizing"; data: PrioritizationReport };

export interface PreviewDeletionRefusal {
  organization: string;
  membersHref: string;
}

// Only the explicitly selected local preview has a deletion action.
export type AccountDeletion =
  | { kind: "signed-in" | "guest" }
  | {
      kind: "preview";
      confirm: (() => PreviewDeletionRefusal | undefined) | undefined;
    };

export interface WorkspaceSessionControls extends WorkspaceAccountControls {
  deletion: AccountDeletion | undefined;
  canOpenOrganizationWorkspace: boolean;
}

export interface AccountSettingsPreview {
  username: string;
  email: string;
  subscriptions: {
    projectSlug: string;
    projectTitle: string;
    enabled: boolean;
    activities: { id: string; title: string; enabled: boolean }[];
  }[];
}

export interface ParticipationResponse {
  id: string;
  fields: readonly AnsweredGatheringField[];
}

export type BeginParticipantSurvey = (options: {
  trigger: HTMLElement | undefined;
  resume?: () => void;
}) => Promise<void>;

interface ParticipationConversation {
  projectTitle: string;
  title: string;
  description: string;
  status: "open" | "closed";
  author: ContentAuthor;
}

export type ParticipationViewData = ParticipationConversation &
  (
    | {
        kind: "polis";
        opinions: readonly {
          id: string;
          text: string;
          identity: StatementIdentity;
        }[];
      }
    | { kind: "gathering"; responses: readonly ParticipationResponse[] }
    | {
        kind: "comparisons";
        comparisonMethod: "pairwise" | "bws";
        items: readonly { id: string; content: string }[];
      }
    | {
        kind: "qv";
        allocations: readonly QvAllocationRow[];
        totalCredits: number;
        voteLimit: number;
      }
  );

export interface PolisAnalysisViewData {
  conversationTitle: string;
  participantCount: number;
  voteCount: number;
  opinions: readonly {
    id: string;
    text: string;
    identity: StatementIdentity;
    voteBreakdown: readonly OpinionVoteBreakdown[] | undefined;
    visibilityNotice: "pending" | "hidden" | undefined;
    outcome: "approved" | "divisive" | undefined;
  }[];
  opinionGroups: readonly {
    id: string;
    name: string;
    participantCount: number;
    description: string;
  }[];
}

export interface QvAllocationEditorProps {
  rows: readonly QvAllocationRow[];
  totalCredits?: number;
  voteLimit?: number;
  allowOpposition?: boolean;
  mode: QvBallotMode<{
    trigger: HTMLElement;
    rows: readonly QvAllocationRow[];
  }>;
  onread?: (id: string) => void;
}
