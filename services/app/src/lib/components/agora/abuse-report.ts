import type {
  PostApiV1AbuseReportMineResponse,
  PostApiV1AbuseReportSubmitData,
  PostApiV1AbuseReportSubmitResponse,
} from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";

export type Report = PostApiV1AbuseReportSubmitData["body"];
export type Target = Exclude<Report["target"], { kind: "user" }>;
export interface ReportSelection {
  target: Target;
  opener: HTMLElement;
  owner: string | undefined;
  displayedText?: string;
}
export type Reason = Report["reason"];
type Receipt = PostApiV1AbuseReportSubmitResponse;
export const reportLabels = {
  opinion: m.participant_statement_report,
  prioritizationItem: m.participant_statement_report,
  gatheringResponse: m.abuse_response,
  conversation: m.abuse_activity,
  projectConversation: m.abuse_activity,
  project: m.abuse_project,
  organization: m.abuse_organization,
};
export const reportSubjects = {
  opinion: m.authoring_statement,
  prioritizationItem: m.authoring_statement,
  gatheringResponse: m.abuse_history_response,
  conversation: m.collection_activity,
  user: m.abuse_history_account,
  project: m.collection_project,
  organization: m.abuse_history_organization,
} satisfies Record<
  PostApiV1AbuseReportMineResponse["reports"][number]["kind"],
  () => string
>;
export const reasons = {
  inappropriate: m.abuse_inappropriate,
  spam: m.abuse_spam,
  harassment: m.abuse_antisocial,
  doxing: m.abuse_doxing,
  misleading: m.abuse_misleading,
  impersonation: m.abuse_impersonation,
  malicious_link: m.abuse_malicious,
  illegal: m.abuse_illegal,
  duplicate: m.abuse_duplicate,
  off_topic: m.abuse_topic,
  facilitator_misconduct: m.abuse_facilitator,
  other: m.abuse_other,
} satisfies Record<Reason, () => string>;
export const localStatuses = {
  open: m.abuse_open,
  dismissed: m.abuse_dismissed,
  moderated: m.moderation_moderated,
  unavailable: m.abuse_closed,
} satisfies Record<NonNullable<Receipt["facilitatorStatus"]>, () => string>;
export const siteStatuses = {
  received: m.abuse_received,
  reviewing: m.abuse_reviewing,
  action: m.abuse_action,
  closed: m.abuse_closed,
} satisfies Record<Receipt["siteStatus"], () => string>;
export function reportScope(target: Target) {
  switch (target.kind) {
    case "opinion":
    case "gatheringResponse":
    case "prioritizationItem":
      return "contribution";
    case "conversation":
    case "projectConversation":
      return "activity";
    case "project":
    case "organization":
      return target.kind;
  }
}
export function reasonChoices(target: Target) {
  const choices: Reason[] = [
    "inappropriate",
    "spam",
    "harassment",
    "doxing",
    "misleading",
    "impersonation",
    "malicious_link",
    "illegal",
  ];
  const scope = reportScope(target);
  if (scope === "contribution") choices.push("duplicate", "off_topic");
  if (scope === "activity") choices.unshift("facilitator_misconduct");
  choices.push("other");
  return choices.map((value) => ({ value, label: reasons[value]() }));
}
export function fieldChoices(target: Target) {
  if (target.kind === "organization")
    return [
      { target: { ...target, field: "identity" }, label: m.abuse_identity() },
      {
        target: { ...target, field: "description" },
        label: m.abuse_description(),
      },
      { target: { ...target, field: "logo" }, label: m.abuse_logo() },
      { target: { ...target, field: "cover" }, label: m.abuse_cover() },
      { target: { ...target, field: "website" }, label: m.abuse_link() },
      { target: { ...target, field: "other" }, label: m.abuse_other() },
    ] satisfies { target: Target; label: string }[];
  if (target.kind === "project")
    return [
      { target: { ...target, field: "identity" }, label: m.abuse_identity() },
      {
        target: { ...target, field: "description" },
        label: m.abuse_description(),
      },
      { target: { ...target, field: "banner" }, label: m.abuse_banner() },
      { target: { ...target, field: "credit" }, label: m.abuse_credit() },
      { target: { ...target, field: "link" }, label: m.abuse_link() },
      { target: { ...target, field: "other" }, label: m.abuse_other() },
    ] satisfies { target: Target; label: string }[];
  return [];
}
