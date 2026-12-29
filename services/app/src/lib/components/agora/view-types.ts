import type { Snippet } from "svelte";

import type { AccountDeletionBlocker } from "#lib/api/account-deletion.js";
import type { Client } from "#lib/api/generated/client/index.js";
import type { MappingOpinion } from "#lib/api/mapping-vote.js";
import type {
  PolisAnalysis,
  PolisAnalysisSnapshot,
  PolisOpinion,
} from "$logic/agora/polis-analysis.js";
import type {
  ComparisonAnalysis,
  ComparisonAnalysisSnapshot,
  PrioritizationAnalysis,
  PrioritizationAnalysisItem,
} from "$logic/agora/prioritization-analysis.js";
import type { QvAllocationRow } from "$logic/agora/qv-allocation.js";
import type { SpokenLanguagePreferences } from "$logic/agora/spoken-languages.js";
import type { SubmittedStatementIdentity } from "$logic/agora/statement-identity.js";
import type { MergedStatementDraft } from "$state/agora/participant-statement-draft.js";
import type { createParticipationHistoryScope } from "$state/agora/participation-history.svelte.js";
import type {
  QvBallotMode,
  QvItemReading,
  ReadQvItem,
  WorkspaceAccountControls,
  WorkspaceUser,
} from "$ui/agora/view-types.js";
import type { SelectItem } from "$ui/shared/view-types.js";

import type { NormalizedUserRichText } from "../../../../../shared/src/richText.js";
import type { ReportSelection } from "./abuse-report.js";
import type { ParticipantComparisonFilter } from "./participant-comparison-filter.js";
import type { ParticipantOpinionFilter } from "./participant-opinion-filter.js";

export interface MappingGenerationVerifier {
  verify(current: () => boolean): Promise<string | undefined>;
  getCancel(): (() => void) | undefined;
}

export interface LinkedContributionPager {
  more: boolean;
  loading: boolean;
  loadingMore: boolean;
  failed: boolean;
  loadMore: () => Promise<unknown>;
}

export type ParticipantStatementFilter =
  ParticipantOpinionFilter | ParticipantComparisonFilter;

export type ParticipantActivityTab = "participate" | "analysis";
export interface AnalysisOpinionSelection {
  id: string;
  opener: HTMLElement;
}
export type OpenAnalysisOpinion = (selection: AnalysisOpinionSelection) => void;
export type AnalysisOpinionBody = Snippet<[text: string, actions?: Snippet]>;
export type ReadAnalysisOpinion = Snippet<
  [
    opinion: PolisOpinion,
    body: AnalysisOpinionBody,
    onreport: (selection: ReportSelection) => void,
  ]
>;
export type GatheringAnalysisSection = "responses" | "me" | "survey";

export interface ParticipantBallotFilters {
  opinion: ParticipantOpinionFilter;
  comparison: ParticipantComparisonFilter;
}

export interface StatementComposerHandle {
  begin(): void;
  acceptMergedDraft(draft: MergedStatementDraft): void;
  isOpen(): boolean;
  requestClose(afterClose?: () => void): void;
}

export interface LiveStatementComposerHandle {
  begin: (trigger: HTMLElement, item?: MappingOpinion) => Promise<void>;
  isOpen: () => boolean;
  addControl: () => ParticipantStatementControls["add"];
}

export interface StatementAdmission {
  opener: HTMLElement;
  onpresent: () => void;
  onadmitted: () => void;
}

export type OpenEmailUpdates = (view: "new" | "sent") => void;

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
    resume?: boolean;
    open: (trigger: HTMLButtonElement) => void;
  };
}

export type LocalStatementSubmission = NormalizedUserRichText & {
  id: string;
  pendingReview?: boolean;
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

export type AccountDeletionResult =
  | { kind: "deleted" }
  | { kind: "blocked"; organizations: readonly AccountDeletionBlocker[] }
  | { kind: "active" | "unavailable" };

export interface AccountDeletion {
  kind: "signed-in" | "guest";
  review: () => Promise<readonly AccountDeletionBlocker[]>;
  confirm: () => Promise<AccountDeletionResult>;
}

export interface AccountSettingsUser extends WorkspaceUser {
  usernameFetching: boolean;
  settingsClient: Client;
  readContacts: (signal: AbortSignal) => Promise<{
    email?: string;
    maskedPhone?: string;
  }>;
  spokenLanguages: SpokenLanguagePreferences;
  sessionActions: {
    logout: (scope: "current" | "all") => void;
    reportError: (cause: unknown) => void;
  };
}

export interface WorkspaceSessionControls extends WorkspaceAccountControls {
  guest?: WorkspaceUser;
  sessionUnavailable?: boolean;
  retrySession?: () => void;
  account?: AccountSettingsUser;
  deletion: AccountDeletion | undefined;
  historyScope: ReturnType<typeof createParticipationHistoryScope>;
}

export type BeginParticipantSurvey = (options: {
  trigger: HTMLElement | undefined;
  resume?: () => void;
}) => Promise<void>;

export interface LiveSurveyQuestion {
  screen: () =>
    | {
        title: string;
        questionHeading: {
          id: string;
          required: boolean;
          describedBy?: string;
        };
        footer: Snippet;
      }
    | undefined;
}

export interface QvAllocationEditorProps {
  rows: readonly QvAllocationRow[];
  live?: {
    dirty: boolean;
    blocked: boolean;
    withdrawalBlocked?: boolean;
    change: (rows: readonly QvAllocationRow[] | undefined) => void;
    feedback: Snippet;
    itemReading: QvItemReading;
    slotIds: readonly string[];
  };
  totalCredits?: number;
  showCreditBalance?: boolean;
  voteLimit?: number;
  allowOpposition?: boolean;
  mode: QvBallotMode<{
    trigger: HTMLElement;
    rows: readonly QvAllocationRow[];
  }>;
  onread?: ReadQvItem;
  readingId?: string;
}
