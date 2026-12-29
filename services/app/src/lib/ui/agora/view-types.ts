import type { RadioGroup } from "bits-ui";
import type { Snippet } from "svelte";

import type { ContentAuthor } from "$logic/agora/content-author.js";
import type { AnsweredGatheringField } from "$logic/agora/gathering-format.js";
import type {
  LinkedConversationSuggestion,
  LinkedSourceAtPublish,
} from "$logic/agora/linked-conversation.js";
import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
import type { SpokenLanguagePreferences } from "$logic/agora/spoken-languages.js";
import type { StatementIdentity } from "$logic/agora/statement-identity.js";
import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";
import type { IconName } from "$ui/shared/view-types.js";

import type { ProjectBannerGradient } from "./project-banner.js";
import type { createWorkspaceScroll } from "./workspace-scroll.svelte.js";

export type ConversationMetric =
  "participants" | "votes" | "comparisons" | "responses";
export type CloseActionMenu = (afterClose?: () => void) => void;

export interface ConversationMethodPanelProps<Value extends string> {
  title: string;
  description?: string;
  actions?: Snippet;
  items: readonly {
    value: Value;
    label: string;
    description: string;
    icon: IconName;
    disabled?: boolean;
  }[];
  selected: NoInfer<Value> | undefined;
  /** Omit to show a locked method with all choices disabled. */
  onselect?: (value: NoInfer<Value>) => void;
}

export type ConversationViewStatus = "draft" | "open" | "closed";
export type OpinionVoteChoice = "disagree" | "pass" | "agree";

export interface BwsSelection {
  readonly best?: string;
  readonly worst?: string;
}

export interface ParticipationCompletion {
  title: string;
  description: string;
  action?: { label: string; onclick: () => void };
}

export type ParticipationFooterAction =
  | { kind: "submit"; label: string; disabled: boolean; loading?: boolean }
  | {
      kind: "button";
      label: string;
      activate: ((trigger: HTMLElement) => void) | undefined;
    }
  | { kind: "complete"; completion: ParticipationCompletion };

export type QvBallotMode<SubmitInput = HTMLElement> =
  | {
      kind: "editing";
      onsubmit?: (input: SubmitInput) => void;
    }
  | {
      kind: "saved";
      onsubmit?: (input: SubmitInput) => void;
      oncancel?: (trigger: HTMLElement) => void;
      onwithdraw: (trigger: HTMLElement) => void;
    }
  | { kind: "closed"; onwithdraw?: (trigger: HTMLElement) => void }
  | { kind: "submitted"; completion: ParticipationCompletion };

export interface ProjectView {
  id: string;
  title: string;
  description: string;
  organization: string;
  coverImageSrc?: string;
  bannerGradient?: ProjectBannerGradient;
  directoryVisibility?: "listed" | "unlisted";
  conversationCount: number;
  participantCount?: number;
}

export interface ConversationView {
  id: string;
  title: string;
  description: string;
  kind: ConversationViewKind;
  method?: PrioritizationMethod;
  status: ConversationViewStatus;
  contentCount: number;
  voteCount: number;
  participantCount: number;
}

export interface OpinionVoteBreakdown {
  choice: OpinionVoteChoice;
  label: string;
  count: number;
  percentage: number;
}

export interface OpinionReviewAction {
  readonly kind: "moderate" | "undo";
  readonly onopen: (opener: HTMLElement) => void;
}

export type ParticipantOpinionMenuItem =
  | { kind: "viewOriginal"; href: string }
  | { kind: "copy"; link: string }
  | {
      kind: "report" | "edit" | "delete" | "withdraw";
      label?: string;
      disabled?: boolean;
      open: (opener: HTMLElement) => void;
    };

export interface QvAllocationView {
  id: string;
  content: string;
  votes: number;
  squarePercent: number;
  fewerDisabled: boolean;
  moreDisabled: boolean;
}

export type QvItemReading = Snippet<
  [
    id: string,
    render: Snippet<[content: string, translation: Snippet, actions: Snippet]>,
  ]
>;

export type ReadQvItem = (id: string, reading: Snippet) => void;

export interface SurveyQuestionLabels {
  prompt: string;
  options: ReadonlyMap<string, string>;
}

export type SurveyQuestionBody = Snippet<
  [labels?: SurveyQuestionLabels, control?: Snippet]
>;

export type SurveyQuestionReading = Snippet<
  [id: string, scope: "project" | "activity", render: SurveyQuestionBody]
>;

export type WorkspaceNavigationIcon = "folder" | "history" | "explore" | "bell";
export type WorkspaceNavigationId =
  "projects" | "history" | "explore" | "notifications";
export type WorkspaceActive =
  "home" | "organizations" | WorkspaceNavigationId | { projectHref: string };
export type WorkspaceDestination =
  | { kind: "link"; href: string }
  | { kind: "action"; onselect: () => void }
  | { kind: "unavailable" };
export interface AccountActions {
  accountSettingsHref?: string;
  rememberSettingsOpener?: (opener: HTMLElement) => void;
  organizationsHref?: string;
  logout?: () => void;
}
export interface WorkspaceUser {
  userId: string;
  isGuest?: boolean;
  username: string | undefined;
  email?: string;
  maskedPhone?: string;
  readContacts?: (
    signal: AbortSignal,
  ) => Promise<Pick<WorkspaceUser, "email" | "maskedPhone">>;
  spokenLanguages?: SpokenLanguagePreferences;
  retryUsername?: () => void;
}

export interface WorkspaceNavigationItem {
  id: WorkspaceNavigationId;
  label: string;
  badge?: string;
  icon: WorkspaceNavigationIcon;
  group: "facilitate" | "participate" | "updates";
  destination: WorkspaceDestination;
}

export interface WorkspaceProjectLink {
  value: string;
  label: string;
  managingOrganizationNames: readonly string[];
  href: string | undefined;
}

export interface WorkspaceLoginTarget {
  opener: HTMLElement;
  returnTo?: "organizations" | "current";
  resumeSubscription?: boolean;
  // The mobile drawer must release focus before presenting a dialog or toast.
  afterCheck?: (present: (opener: HTMLElement) => void) => void;
}

export interface WorkspaceAccountControls {
  account?: WorkspaceUser;
  accountStatus?: "checking" | Snippet<[compact: boolean]>;
  workspaceStatus?: Snippet;
  accountActions?: AccountActions;
  loadingLoginButton?: HTMLElement;
  onlogin?: (target: WorkspaceLoginTarget) => void;
}

export interface WorkspaceNavigationProps extends WorkspaceAccountControls {
  onsettings: (opener: HTMLElement) => void;
  navigation: readonly WorkspaceNavigationItem[];
  active: WorkspaceActive;
  dir: "ltr" | "rtl";
  projects?: readonly WorkspaceProjectLink[];
  oncreateproject?: (opener: HTMLElement) => void;
}

export interface AppShellProps extends WorkspaceNavigationProps {
  scroll?: ReturnType<typeof createWorkspaceScroll>;
  headerStart?: Snippet;
  headerCenter?: Snippet;
  header?: Snippet;
  contentRef?: HTMLElement | null;
  children: Snippet;
  participant?: boolean;
  back?: {
    href: string | undefined;
    destination: string;
    activity?: WorkspacePageIdentity["activity"];
    label: string;
    onclick?: (event: MouseEvent) => void;
  };
  compactPage?: WorkspacePageIdentity;
}

export interface WorkspacePageIdentity {
  title: string;
  activity?:
    | { kind: Exclude<ConversationViewKind, "prioritizing">; method?: never }
    | { kind: "prioritizing"; method?: PrioritizationMethod };
}

export type WorkspaceSidebarProps = WorkspaceNavigationProps & {
  projectsExpanded?: boolean;
  onfollow: () => void;
} & (
    | { mobileClose: Snippet; collapsed: false; ontoggle?: never }
    | { mobileClose?: never; collapsed: boolean; ontoggle: () => void }
  );

export interface ChoiceItem {
  value: string;
  content: string;
  label: string;
  translation?: Snippet;
}

export type ReadChoice = (input: {
  value: string;
  opener: HTMLElement;
}) => void;

export interface ChoiceGroupProps {
  label: string;
  items: readonly ChoiceItem[];
  selected: string | undefined;
  onselect: (value: string | undefined) => void;
  onread?: ReadChoice;
  detailsHeader?: Snippet<[id: string]>;
  disabled?: boolean;
  clearOnly?: boolean;
  rootProps?: Omit<
    RadioGroup.RootProps,
    "children" | "value" | "disabled" | "onValueChange" | "ref"
  >;
  ref?: RadioGroup.RootProps["ref"];
}

export interface NotificationItemProps {
  title: string;
  linkLabel?: string;
  projectTitle?: string;
  organizationName?: string;
  roleChange?: { previous: string; current: string };
  pending?: boolean;
  disclosure?: { expanded: boolean; toggle: () => void };
  conversation?: {
    title: string;
    kind?: ConversationViewKind;
    method?: PrioritizationMethod;
  };
  onread?: () => void;
  marking?: boolean;
  href?: string;
  dialog?: { row: string; open: (trigger: HTMLElement) => void };
  leading: IconName | { username: string };
  excerpt?: string;
  detail?: string;
  createdAt: string;
  unread: boolean;
}

export interface ContentCardProps {
  author: ContentAuthor;
  fields: readonly AnsweredGatheringField[];
  translation?: Snippet;
  position: { current: number; total: number };
  onread: (opener: HTMLElement) => void;
}

export interface OpinionVoteControlsProps {
  label: string;
  voteBreakdown?: readonly OpinionVoteBreakdown[];
  selected: OpinionVoteChoice | undefined;
  onvote: ((choice: OpinionVoteChoice) => void) | undefined;
  disabled?: boolean;
  locked?: boolean;
}

export interface OpinionCardProps extends Omit<
  OpinionVoteControlsProps,
  "label"
> {
  text: string;
  identity: StatementIdentity;
  edited?: boolean;
  visibilityNotice?: "pending" | "hidden";
  actions?: Snippet;
}

interface CreditedSource extends Pick<
  LinkedSourceAtPublish,
  "title" | "description" | "conversationType"
> {
  href?: string;
}

export interface LinkedConversationPickerOpening {
  option: LinkedConversationSuggestion;
  opener: HTMLElement;
}

export interface LinkedConversationCreditView {
  source: CreditedSource | undefined;
}
