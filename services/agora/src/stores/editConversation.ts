import { defineStore } from "pinia";
import { uid } from "quasar";
import { getConversationUpdatesOverrideUpdate } from "src/components/newConversation/createConversationUpdatesSettingsLogic";
import type {
  ConversationFormState,
  PostAsSettings,
} from "src/composables/conversation/draft/conversationDraft.types";
import type {
  ConversationEmailUpdateConfigurationResponse,
  GetConversationForEditResponse,
  UpdateConversationRequest,
} from "src/shared/types/dto";
import type { ConversationProjectTarget } from "src/shared/types/zod";
import { getConversationProjectTargetKey } from "src/shared/utils/conversationProject";
import {
  areConversationTypeConfigsEqual,
  projectConversationTypeConfig,
} from "src/shared/utils/conversationTypeConfig";
import { useAuthenticationStore } from "src/stores/authentication";
import { areConversationMultilingualSettingsEqual } from "src/utils/translation/conversationMultilingualSetting";
import { computed, ref, watch } from "vue";

export type EditableConversation = Extract<
  GetConversationForEditResponse,
  { success: true }
>;
export type ConversationUpdatesConfiguration = Extract<
  Extract<
    ConversationEmailUpdateConfigurationResponse,
    { success: true }
  >["configuration"],
  { target: "conversation" }
>;

export interface EditConversationDetails {
  original: EditableConversation;
  form: ConversationFormState;
  projectTarget: ConversationProjectTarget;
  emailConfiguration: ConversationUpdatesConfiguration | undefined;
  emailOverride: boolean | undefined;
  originalEmailOverride: boolean | undefined;
}

export interface EditConversationSession extends EditConversationDetails {
  aiSuggestionDraftId: string;
  postAs: PostAsSettings;
  newSeedOpinions: string[];
  existingSeedOpinions: ExistingSeedOpinionDraft[];
  participantPolicyNeedsRefresh: boolean;
  isSaving: boolean;
}

export interface ExistingSeedOpinionDraft {
  slugId: string;
  sourceVersion: string;
  originalContent: string;
  content: string;
  deleted: boolean;
  editing: EditableConversation["seedOpinions"][number]["editing"];
}

function hasExistingSeedOpinionChanges(
  session: EditConversationSession
): boolean {
  return session.existingSeedOpinions.some(
    (opinion) => opinion.deleted || opinion.content !== opinion.originalContent
  );
}

export function buildSeedOpinionChanges(
  session: EditConversationSession
): NonNullable<UpdateConversationRequest["seedOpinionChanges"]> {
  return session.existingSeedOpinions.flatMap<
    NonNullable<UpdateConversationRequest["seedOpinionChanges"]>[number]
  >((opinion) => {
    const identity = {
      slugId: opinion.slugId,
      sourceVersion: opinion.sourceVersion,
    };
    if (opinion.deleted) return [{ ...identity, action: "delete" }];
    if (opinion.content !== opinion.originalContent)
      return [{ ...identity, action: "edit", content: opinion.content }];
    return [];
  });
}

export function createEditConversationForm(
  original: EditableConversation
): ConversationFormState {
  return {
    participantStatements: { ...original.participantStatements },
    title: original.conversationTitle,
    content: original.conversationBody ?? "",
    conversationTypeConfig: original.conversationTypeConfig,
    multilingualSetting: original.multilingualSetting,
    selectedProjectSlug: original.projectLanguageProject?.projectSlug,
    inheritProjectLanguages:
      original.languageSettingsSource === "project_inherited" &&
      original.projectLanguageProject !== undefined,
    isPrivate: !original.isIndexed,
    participationMode: original.participationMode,
    aiLabelingEnabled: original.aiLabelingEnabled,
    preferredOpinionGroupCount: original.preferredOpinionGroupCount,
    surveyConfig: original.surveyConfig ?? null,
  };
}

export function buildEditConversationRequest(
  details: EditConversationDetails
): UpdateConversationRequest {
  const {
    original,
    form,
    projectTarget,
    emailOverride,
    originalEmailOverride,
  } = details;
  const inherited =
    projectTarget.kind === "project" && form.inheritProjectLanguages;
  // An auto-provisioned project appears as “No project” in Vue. Its hidden
  // inheritance is not a request to detach on the next save.
  const originallyInherited =
    original.languageSettingsSource === "project_inherited" &&
    original.projectLanguageProject !== undefined;
  const participationChanged =
    form.participationMode !== original.participationMode;
  return {
    conversationSlugId: original.conversationSlugId,
    editIntent: {
      isIndexed: !form.isPrivate !== original.isIndexed,
      title: form.title !== original.conversationTitle,
      body: form.content !== (original.conversationBody ?? ""),
      participationMode: participationChanged,
      languages:
        inherited !== originallyInherited ||
        (!inherited &&
          !areConversationMultilingualSettingsEqual({
            left: form.multilingualSetting,
            right: original.multilingualSetting,
          })),
    },
    participantStatementsChange:
      original.participantStatements.supported &&
      form.participantStatements.supported &&
      original.participantStatements.enabled !==
        form.participantStatements.enabled
        ? {
            expectedEnabled: original.participantStatements.enabled,
            enabled: form.participantStatements.enabled,
          }
        : undefined,
    projectChange:
      getConversationProjectTargetKey(projectTarget) ===
      getConversationProjectTargetKey(original.projectTarget)
        ? undefined
        : {
            expectedProjectSlug: original.currentProjectSlug,
            target: projectTarget,
          },
    conversationTitle: form.title,
    // A seed-only update must preserve an absent body rather than create a content revision.
    conversationBody:
      form.content === "" && original.conversationBody === undefined
        ? undefined
        : form.content,
    isIndexed: !form.isPrivate,
    participationMode: form.participationMode,
    participationModeSettingsSource: participationChanged
      ? "conversation_override"
      : undefined,
    multilingualSetting: {
      dynamicTranslationEnabled:
        form.multilingualSetting.dynamicTranslationEnabled,
      additionalLanguageCodes: [
        ...form.multilingualSetting.additionalLanguageCodes,
      ].sort(),
    },
    languageSettingsSource: inherited
      ? "project_inherited"
      : "conversation_override",
    conversationTypeConfig:
      form.conversationTypeConfig.conversationType === "polis"
        ? {
            conversationType: "polis",
            votingPresentation: form.conversationTypeConfig.votingPresentation,
            aiLabelingEnabled:
              form.aiLabelingEnabled === original.aiLabelingEnabled
                ? undefined
                : form.aiLabelingEnabled,
            preferredOpinionGroupCount:
              form.preferredOpinionGroupCount ===
              original.preferredOpinionGroupCount
                ? undefined
                : form.preferredOpinionGroupCount,
          }
        : form.conversationTypeConfig,
    expectedConversationTypeConfig: areConversationTypeConfigsEqual({
      left: original.conversationTypeConfig,
      right: form.conversationTypeConfig,
    })
      ? undefined
      : projectConversationTypeConfig(original.conversationTypeConfig),
    conversationEmailUpdateEnabledOverride:
      getConversationUpdatesOverrideUpdate({
        currentOverride: emailOverride,
        originalOverride: originalEmailOverride,
      }),
  };
}

export function hasEditConversationDetailsChanges(
  details: EditConversationDetails
): boolean {
  const baseline = buildEditConversationRequest({
    ...details,
    form: createEditConversationForm(details.original),
    projectTarget: details.original.projectTarget,
    emailOverride: details.originalEmailOverride,
  });
  return (
    JSON.stringify(buildEditConversationRequest(details)) !==
    JSON.stringify(baseline)
  );
}

export const useEditConversationStore = defineStore("editConversation", () => {
  const auth = useAuthenticationStore();
  const session = ref<EditConversationSession>();
  const isSaving = computed(() => session.value?.isSaving ?? false);
  const hasUnsavedChanges = computed(
    () =>
      session.value !== undefined &&
      (session.value.newSeedOpinions.length > 0 ||
        hasExistingSeedOpinionChanges(session.value) ||
        hasEditConversationDetailsChanges(session.value))
  );

  function start(
    value: Omit<
      EditConversationSession,
      | "existingSeedOpinions"
      | "aiSuggestionDraftId"
      | "participantPolicyNeedsRefresh"
    >
  ): void {
    session.value = {
      ...value,
      aiSuggestionDraftId: uid(),
      participantPolicyNeedsRefresh: false,
      existingSeedOpinions: value.original.seedOpinions.map((opinion) => ({
        slugId: opinion.slugId,
        sourceVersion: opinion.sourceVersion,
        originalContent: opinion.content,
        content: opinion.content,
        deleted: false,
        editing: opinion.editing,
      })),
    };
  }
  function clear(): void {
    session.value = undefined;
  }

  watch([() => auth.userId, () => auth.isLoggedIn], clear, { flush: "sync" });

  return { session, isSaving, hasUnsavedChanges, start, clear };
});
