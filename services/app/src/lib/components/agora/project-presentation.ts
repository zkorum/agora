import * as m from "#lib/paraglide/messages.js";
import type { ProjectAttribution } from "$logic/agora/project-attribution.js";
import type {
  CreateProjectInput,
  ProjectLanguageCode,
} from "$logic/agora/project-creation.js";
import {
  getProjectBodyStatus,
  projectBodyCharacterLimit,
} from "$logic/agora/project-rich-text.js";
import { formatCharacterCount } from "$logic/shared/format-amount.js";
import type { IconName } from "$ui/shared/view-types.js";

export function getProjectLocalizationRows(
  drafts: CreateProjectInput["contentLocalizations"],
) {
  return drafts.map((draft) => ({
    draft,
    status: getProjectBodyStatus(draft.body),
  }));
}

export function getActiveProjectLocalizationDrafts({
  drafts,
  targetLanguageCodes,
  dynamicTranslationEnabled,
}: {
  drafts: ReturnType<typeof getProjectLocalizationRows>;
  targetLanguageCodes: readonly ProjectLanguageCode[];
  dynamicTranslationEnabled: boolean;
}) {
  return drafts
    .filter(({ draft }) => targetLanguageCodes.includes(draft.languageCode))
    .map(({ draft, status }) => {
      const translationRequired =
        !dynamicTranslationEnabled ||
        draft.projectTitle.trim() !== "" ||
        status.html !== "" ||
        status.failure !== undefined;
      return { draft, status, translationRequired };
    });
}

export function getProjectBodyEditorFeedback({
  status,
  error,
}: {
  status: ReturnType<typeof getProjectBodyStatus>;
  error?: string;
}) {
  return {
    countLabel: formatCharacterCount({
      count: status.characterCount,
      limit: projectBodyCharacterLimit,
    }),
    invalidMessage: projectBodyError(status.failure) ?? error,
  };
}

export function projectBodyError(
  failure: ReturnType<typeof getProjectBodyStatus>["failure"],
) {
  if (failure === "plain_text_too_long") return m.project_body_too_long();
  if (failure === "html_too_long") return m.project_body_html_too_long();
  return undefined;
}

export function projectAttributionRoleLabels() {
  return {
    project_owner: m.project_create_credit_project_owner(),
    partner: m.project_create_credit_partner(),
    sponsor: m.project_create_credit_sponsor(),
  } satisfies Record<ProjectAttribution["role"], string>;
}

type ParticipationMode = CreateProjectInput["authentication"];
interface ParticipationModePresentation {
  icon: IconName;
  label: () => string;
  help: () => string;
}

const participationModeMessages = {
  guest: {
    icon: "people",
    label: m.project_create_guest,
    help: m.project_workspace_guest_help,
  },
  account_required: {
    icon: "user",
    label: m.project_create_account,
    help: m.project_workspace_account_help,
  },
  email_verification: {
    icon: "mail",
    label: m.project_create_email,
    help: m.project_workspace_email_help,
  },
  strong_verification: {
    icon: "shield",
    label: m.project_create_strong,
    help: m.project_workspace_strong_help,
  },
} satisfies Record<ParticipationMode, ParticipationModePresentation>;

export function projectParticipationModeLabel(mode: ParticipationMode) {
  return participationModeMessages[mode].label();
}

function localizeChoices<Value extends string>(
  messages: Record<Value, ParticipationModePresentation>,
) {
  const choices = [];
  for (const value in messages) {
    if (!Object.hasOwn(messages, value)) continue;
    const { icon, label, help } = messages[value];
    choices.push({ value, icon, label: label(), help });
  }
  return choices;
}

export function projectParticipationModeChoices() {
  return localizeChoices(participationModeMessages);
}

export function projectEmailUpdatesLabels() {
  return {
    off: m.project_create_email_off(),
    ask: m.project_create_email_ask(),
  } satisfies Record<CreateProjectInput["emailUpdates"], string>;
}
