<template>
  <NewConversationLayout v-slot="{ isActive }">
    <Teleport v-if="isActive && !isNavigatingAway" to="#page-header">
      <DefaultMenuBar :click-to-scroll-top="false">
        <template #left>
          <BackButton :fallback-route="{ name: '/' }" />
        </template>
        <template #right>
          <PrimeButton
            :label="
              isSubmitButtonLoading
                ? t('importButton')
                : conversationDraft.importSettings.importType !== null
                  ? t('importButton')
                  : t('nextButton')
            "
            :loading="isSubmitButtonLoading"
            :disabled="
              isSubmitButtonLoading ||
              ((projectSelectOptions.length > 0 || isLoadingProjectOptions) &&
                selectedProjectVisibility === undefined) ||
              hasActiveImport ||
              isTitleOverLimit ||
              isBodyOverLimit ||
              isManualTitleEmpty
            "
            @click="onSubmit()"
          />
        </template>
      </DefaultMenuBar>
    </Teleport>

    <div class="container">
      <NewConversationControlBar
        v-model:is-private="isPrivate"
        v-model:post-as="postAs"
        v-model:conversation-type-config="conversationTypeConfig"
        v-model:import-settings="importSettings"
        v-model:external-source-config="externalSourceConfig"
        v-model:title="title"
        v-model:content="content"
        v-model:ai-labeling-enabled="aiLabelingEnabled"
        v-model:preferred-opinion-group-count="preferredOpinionGroupCount"
        :is-edit-mode="false"
        :project-visibility="selectedProjectVisibility"
        :participation-mode="participationMode"
        :allowed-post-as="undefined"
        @update:participation-mode="updateParticipationModeWithReachWarning"
      >
        <template #extra-controls>
          <ConversationProjectSelect
            v-if="projectSelectOptions.length > 0"
            :options="projectSelectOptions"
            :model-value="selectedProjectTarget"
            :fallback-label="undefined"
            @update:model-value="selectProject"
          />
          <CreateConversationUpdatesSettings
            v-if="
              conversationDraft.importSettings.importType === null &&
              selectedEmailUpdatesConfiguration !== undefined
            "
            :model-value="conversationEmailUpdateEnabledOverride"
            scope-kind="project"
            :project-title="
              selectedProjectOption?.projectTitle ?? newProject?.title
            "
            :scope-default-enabled="
              selectedEmailUpdatesConfiguration.scopeDefaultEnabled
            "
            :access="
              selectedEmailUpdatesConfiguration.canConfigure
                ? 'configure'
                : 'none'
            "
            :has-participant-contact-email="
              selectedEmailUpdatesConfiguration.hasParticipantContactEmail
            "
            mode="create"
            @update:model-value="updateEmailUpdatesWithReachWarning"
          />
        </template>
      </NewConversationControlBar>

      <ConversationUpdatesPartialEmailReachDialog
        v-model="partialEmailReachWarningMode"
        @action="handlePartialEmailReachAction"
      />

      <!-- Active Import Banner -->
      <ActiveImportBanner
        v-if="hasActiveImport && activeImportQuery.data.value?.hasActiveImport"
        :import-slug-id="activeImportQuery.data.value.importSlugId"
      />

      <div class="contentFlexStyle">
        <!-- GitHub config fields (inline) -->
        <div v-if="externalSourceConfig !== null" class="github-config-section">
          <div class="github-config-header">
            <q-icon name="mdi-github" size="1.2rem" />
            <span>{{ t("githubConfig") }}</span>
          </div>
          <div class="github-config-fields">
            <div class="github-field">
              <label class="github-field-label">{{
                t("githubRepository")
              }}</label>
              <input
                v-model="externalSourceConfig.repository"
                type="text"
                class="github-field-input"
                :placeholder="t('githubRepositoryPlaceholder')"
              />
            </div>
            <div class="github-field">
              <label class="github-field-label">{{ t("githubLabel") }}</label>
              <input
                v-model="externalSourceConfig.label"
                type="text"
                class="github-field-input"
                :placeholder="t('githubLabelPlaceholder')"
              />
            </div>
          </div>
        </div>

        <div
          v-if="conversationDraft.importSettings.importType === null"
          ref="titleInputRef"
        >
          <div v-if="showTitleError" class="titleErrorMessage">
            <q-icon name="mdi-alert-circle" class="titleErrorIcon" />
            {{ t("titleRequired") }}
          </div>

          <Editor
            v-model="title"
            :placeholder="t('titlePlaceholder')"
            :show-toolbar="false"
            :single-line="true"
            :disabled="false"
            :max-length="MAX_LENGTH_CONVERSATION_TITLE"
            :show-character-count="true"
            min-height="auto"
            class="title-editor"
            @update:model-value="updateTitle"
            @update:is-over-limit="(v: boolean) => (isTitleOverLimit = v)"
          />
        </div>
        <div v-else class="import-section">
          <PolisUrlInput
            v-if="conversationDraft.importSettings.importType === 'polis-url'"
            ref="polisUrlInputRef"
            v-model="importSettings.polisUrl"
            v-model:validation-error="validationState.polisUrl.error"
            v-model:show-validation-error="validationState.polisUrl.showError"
          />
          <PolisCsvUpload
            v-else-if="
              conversationDraft.importSettings.importType === 'csv-import'
            "
            ref="polisCsvUploadRef"
            v-model:csv-file-metadata="importSettings.csvFileMetadata"
          />
        </div>

        <div v-if="conversationDraft.importSettings.importType === null">
          <div class="editor-style">
            <Editor
              v-model="content"
              :placeholder="t('bodyPlaceholder')"
              min-height="5rem"
              :show-toolbar="true"
              :single-line="false"
              :disabled="false"
              :max-length="MAX_LENGTH_CONVERSATION_BODY"
              :show-character-count="true"
              @update:model-value="updateContent"
              @update:is-over-limit="(v: boolean) => (isBodyOverLimit = v)"
            />
          </div>
        </div>
      </div>
    </div>

    <NewConversationRouteGuard
      ref="routeGuardRef"
      :allowed-routes="['/conversation/new/seed/']"
      :has-unsaved-changes="isDraftModified"
      :reset-draft="resetDraft"
    />

    <PreParticipationIntentionDialog
      v-model="showLoginDialog"
      :ok-callback="onLoginCallback"
      active-intention="newConversation"
    />
  </NewConversationLayout>
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia";
import Button from "primevue/button";
import PreParticipationIntentionDialog from "src/components/authentication/intention/PreParticipationIntentionDialog.vue";
import ActiveImportBanner from "src/components/conversation/import/ActiveImportBanner.vue";
import BackButton from "src/components/navigation/buttons/BackButton.vue";
import DefaultMenuBar from "src/components/navigation/header/DefaultMenuBar.vue";
import { conversationProjectEditTranslations } from "src/components/newConversation/conversationProjectEdit.i18n";
import type { ConversationProjectSelectOption } from "src/components/newConversation/conversationProjectSelect";
import ConversationProjectSelect from "src/components/newConversation/ConversationProjectSelect.vue";
import ConversationUpdatesPartialEmailReachDialog from "src/components/newConversation/ConversationUpdatesPartialEmailReachDialog.vue";
import {
  areConversationUpdatesReachStatesEqual,
  type ConversationUpdatesReachState,
  getNewConversationDefaultParticipationMode,
  getPartialEmailReachWarning,
  getUnacknowledgedPartialEmailReachWarning,
  type PartialEmailReachAction,
  type PartialEmailReachParticipationMode,
  resolvePartialEmailReachAction,
} from "src/components/newConversation/conversationUpdatesPartialEmailReachLogic";
import CreateConversationUpdatesSettings from "src/components/newConversation/CreateConversationUpdatesSettings.vue";
import PolisCsvUpload from "src/components/newConversation/import/csv/PolisCsvUpload.vue";
import PolisUrlInput from "src/components/newConversation/import/url/PolisUrlInput.vue";
import NewConversationControlBar from "src/components/newConversation/NewConversationControlBar.vue";
import NewConversationLayout from "src/components/newConversation/NewConversationLayout.vue";
import NewConversationRouteGuard from "src/components/newConversation/NewConversationRouteGuard.vue";
import {
  resolveSelectedOrganizationSlug,
  useConversationDraft,
  type ValidationErrorField,
} from "src/composables/conversation/draft";
import { useImportAdmission } from "src/composables/conversation/useImportAdmission";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import {
  MAX_LENGTH_CONVERSATION_BODY,
  MAX_LENGTH_CONVERSATION_TITLE,
} from "src/shared/shared";
import type { GetConversationCreateProjectOptionsResponse } from "src/shared/types/dto";
import type { ConversationProjectTarget } from "src/shared/types/zod";
import type { ParticipationMode } from "src/shared/types/zod";
import { useAuthenticationStore } from "src/stores/authentication";
import { useNewPostDraftsStore } from "src/stores/newConversationDrafts";
import { useUserStore } from "src/stores/user";
import { useCommonApi } from "src/utils/api/common";
import { classifyApiError } from "src/utils/api/error";
import { useBackendPostApi } from "src/utils/api/post/post";
import { isHistoryPathEqual } from "src/utils/nav/historyBack";
import { useNotify } from "src/utils/ui/notify";
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  ref,
  watch,
} from "vue";
import { useRouter } from "vue-router";

import {
  type CreateConversationTranslations,
  createConversationTranslations,
} from "./index.i18n";

defineOptions({
  components: {
    PrimeButton: Button,
  },
});

const Editor = defineAsyncComponent(
  () => import("src/components/editor/Editor.vue")
);

type ProjectTargetFailureReason = Extract<
  GetConversationCreateProjectOptionsResponse,
  { success: false }
>["reason"];

const { t: tProject } = useComponentI18n(conversationProjectEditTranslations);
const { t } = useComponentI18n<CreateConversationTranslations>(
  createConversationTranslations
);
const isNavigatingAway = ref(false);

// Use the conversation draft composable with store sync enabled
const {
  title,
  content,
  selectedProjectSlug,
  createListedPersonalProject,
  conversationEmailUpdateEnabledOverride,
  conversationTypeConfig,
  isPrivate,
  participationMode,
  aiLabelingEnabled,
  preferredOpinionGroupCount,
  postAs,
  importSettings,
  externalSourceConfig,
  validationState,
  validatePolisUrl,
  validateBody: validateBodyField,
  validateForReview,
  updateTitle,
  updateContent,
  isDraftModified,
  resetDraft,
} = useConversationDraft({ syncToStore: true });

const isSubmitButtonLoading = ref(false);
const isTitleOverLimit = ref(false);
const isBodyOverLimit = ref(false);

const isManualTitleEmpty = computed(
  () =>
    conversationDraft.value.importSettings.importType === null &&
    title.value.trim() === ""
);

const isTitleDirty = ref(false);

watch(title, (newTitle) => {
  if (newTitle.trim() !== "") {
    isTitleDirty.value = true;
  }
});

const showTitleError = computed(
  () => isTitleDirty.value && isManualTitleEmpty.value
);

const router = useRouter();

const {
  fetchConversationCreateProjectOptions,
  importConversation,
  importConversationFromCsv,
} = useBackendPostApi();
type ConversationCreateProjectOptionsSuccess = Extract<
  GetConversationCreateProjectOptionsResponse,
  { success: true }
>;
type ConversationCreateProjectOption =
  ConversationCreateProjectOptionsSuccess["projectList"][number];
type ConversationCreateEmailUpdates =
  ConversationCreateProjectOptionsSuccess["noProjectEmailUpdates"];

const conversationCreateProjectOptions = ref<ConversationCreateProjectOption[]>(
  []
);
const noProjectEmailUpdates = ref<ConversationCreateEmailUpdates>();
const newProject = ref<ConversationCreateProjectOptionsSuccess["newProject"]>();
const suggestedProjectSlug = ref<string>();
const destinationSlug = computed(() =>
  createListedPersonalProject.value
    ? undefined
    : (selectedProjectSlug.value ?? suggestedProjectSlug.value)
);
const projectSelectOptions = computed(() => {
  const projects = conversationCreateProjectOptions.value;
  const titles = new Set<string>();
  const duplicates = new Set<string>();
  for (const { projectTitle } of projects) {
    if (titles.has(projectTitle)) duplicates.add(projectTitle);
    titles.add(projectTitle);
  }
  const options = projects.map<ConversationProjectSelectOption>((project) => ({
    target: { kind: "project", projectSlug: project.projectSlug },
    title: duplicates.has(project.projectTitle)
      ? `${project.projectTitle} · ${project.projectSlug}`
      : project.projectTitle,
  }));
  if (newProject.value) {
    options.unshift({
      target: {
        kind: "no_project",
        organizationSlug: postAs.value.postAsOrganization
          ? postAs.value.organizationName
          : undefined,
      },
      title: `+ ${newProject.value.title}`,
    });
  }
  return options;
});
const selectedProjectTarget = computed<ConversationProjectTarget | undefined>(
  () =>
    projectSelectOptions.value.find(({ target }) =>
      target.kind === "project"
        ? target.projectSlug === destinationSlug.value
        : destinationSlug.value === undefined
    )?.target
);
const selectedProjectOption = computed(() =>
  conversationCreateProjectOptions.value.find(
    (project) => project.projectSlug === destinationSlug.value
  )
);
const selectedProjectVisibility = computed(() =>
  destinationSlug.value === undefined
    ? newProject.value?.directoryVisibility
    : selectedProjectOption.value?.directoryVisibility
);
const selectedEmailUpdatesConfiguration = computed(() =>
  destinationSlug.value === undefined
    ? newProject.value
      ? noProjectEmailUpdates.value
      : undefined
    : selectedProjectOption.value?.emailUpdates
);
const partialEmailReachWarningMode = ref<
  PartialEmailReachParticipationMode | undefined
>(undefined);
const acknowledgedPartialEmailReachState = ref<
  ConversationUpdatesReachState | undefined
>(undefined);
let projectOptionsRequestId = 0;
const isLoadingProjectOptions = ref(false);
const projectOptionsRetry = ref(0);
let applyContextEmailVerificationDefault = !hasForwardSeedEntry();

function getCreateConversationUpdatesReachState({
  mode,
  override,
  configuration,
}: {
  mode: ParticipationMode;
  override: boolean | undefined;
  configuration: ConversationCreateEmailUpdates | undefined;
}): ConversationUpdatesReachState {
  return {
    participationMode: mode,
    effectiveEmailUpdatesEnabled:
      configuration !== undefined &&
      configuration.hasParticipantContactEmail &&
      (override ?? configuration.scopeDefaultEnabled),
  };
}

function showReachWarningForTransition({
  previous,
  next,
}: {
  previous: ConversationUpdatesReachState;
  next: ConversationUpdatesReachState;
}): void {
  if (
    !areConversationUpdatesReachStatesEqual({ left: previous, right: next })
  ) {
    acknowledgedPartialEmailReachState.value = undefined;
  }
  const warningMode = getPartialEmailReachWarning({
    previous,
    next,
  });
  if (warningMode !== undefined) {
    partialEmailReachWarningMode.value = warningMode;
  }
}

function applyEmailVerificationDefault(
  configuration: ConversationCreateEmailUpdates | undefined
): void {
  const reachState = getCreateConversationUpdatesReachState({
    mode: participationMode.value,
    override: conversationEmailUpdateEnabledOverride.value,
    configuration,
  });
  participationMode.value = getNewConversationDefaultParticipationMode({
    ...reachState,
    applyEmailVerificationDefault: applyContextEmailVerificationDefault,
  });
  applyContextEmailVerificationDefault = false;
}

function selectProject(target: ConversationProjectTarget): void {
  const projectSlug =
    target.kind === "project" ? target.projectSlug : undefined;
  updateProjectWithReachWarning(projectSlug);
}

function updateParticipationModeWithReachWarning(
  mode: ParticipationMode
): void {
  applyContextEmailVerificationDefault = false;
  const configuration = selectedEmailUpdatesConfiguration.value;
  const previous = getCreateConversationUpdatesReachState({
    mode: participationMode.value,
    override: conversationEmailUpdateEnabledOverride.value,
    configuration,
  });
  participationMode.value = mode;
  showReachWarningForTransition({
    previous,
    next: getCreateConversationUpdatesReachState({
      mode,
      override: conversationEmailUpdateEnabledOverride.value,
      configuration,
    }),
  });
}

function updateEmailUpdatesWithReachWarning(
  override: boolean | undefined
): void {
  const configuration = selectedEmailUpdatesConfiguration.value;
  const previous = getCreateConversationUpdatesReachState({
    mode: participationMode.value,
    override: conversationEmailUpdateEnabledOverride.value,
    configuration,
  });
  conversationEmailUpdateEnabledOverride.value = override;
  showReachWarningForTransition({
    previous,
    next: getCreateConversationUpdatesReachState({
      mode: participationMode.value,
      override,
      configuration,
    }),
  });
}

function updateProjectWithReachWarning(projectSlug: string | undefined): void {
  const previous = getCreateConversationUpdatesReachState({
    mode: participationMode.value,
    override: conversationEmailUpdateEnabledOverride.value,
    configuration: selectedEmailUpdatesConfiguration.value,
  });
  const configuration =
    projectSlug === undefined
      ? noProjectEmailUpdates.value
      : conversationCreateProjectOptions.value.find(
          (project) => project.projectSlug === projectSlug
        )?.emailUpdates;
  createListedPersonalProject.value =
    projectSlug === undefined && !postAs.value.postAsOrganization
      ? true
      : undefined;
  selectedProjectSlug.value = projectSlug;
  conversationEmailUpdateEnabledOverride.value = undefined;
  applyEmailVerificationDefault(configuration);
  showReachWarningForTransition({
    previous,
    next: getCreateConversationUpdatesReachState({
      mode: participationMode.value,
      override: undefined,
      configuration,
    }),
  });
}

function handlePartialEmailReachAction(action: PartialEmailReachAction): void {
  const resolution = resolvePartialEmailReachAction({
    action,
    participationMode: participationMode.value,
    conversationEmailUpdateEnabledOverride:
      conversationEmailUpdateEnabledOverride.value,
  });
  participationMode.value = resolution.participationMode;
  conversationEmailUpdateEnabledOverride.value =
    resolution.conversationEmailUpdateEnabledOverride;
  acknowledgedPartialEmailReachState.value =
    action === "keep_updates_on"
      ? getCreateConversationUpdatesReachState({
          mode: participationMode.value,
          override: conversationEmailUpdateEnabledOverride.value,
          configuration: selectedEmailUpdatesConfiguration.value,
        })
      : undefined;
  partialEmailReachWarningMode.value = undefined;
}

// Disable the warning since Vue template refs can be potentially null
// eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
const routeGuardRef = ref<InstanceType<
  typeof NewConversationRouteGuard
> | null>(null);

// eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
const polisUrlInputRef = ref<InstanceType<typeof PolisUrlInput> | null>(null);
// eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
const polisCsvUploadRef = ref<InstanceType<typeof PolisCsvUpload> | null>(null);
const titleInputRef = ref<HTMLDivElement | null>(null);

const { conversationDraft } = storeToRefs(useNewPostDraftsStore());
const { profileData } = storeToRefs(useUserStore());

const { isLoggedIn, userId } = storeToRefs(useAuthenticationStore());
const { handleAxiosErrorStatusCodes } = useCommonApi();
const { showNotifyMessage } = useNotify();

const showLoginDialog = ref(false);

const { activeImportQuery, hasActiveImport, recordAcceptedImport } =
  useImportAdmission({
    isLoggedIn,
    importType: () => conversationDraft.value.importSettings.importType,
  });

watch(
  () => ({
    isLoggedIn: isLoggedIn.value,
    retry: projectOptionsRetry.value,
    account: userId.value,
    postAsOrganization: postAs.value.postAsOrganization,
    organizationName: postAs.value.organizationName,
    profileDataLoaded:
      postAs.value.postAsOrganization && profileData.value.dataLoaded,
    organizationList: postAs.value.postAsOrganization
      ? profileData.value.organizationList
      : undefined,
  }),
  async (
    {
      isLoggedIn,
      retry,
      account,
      postAsOrganization,
      organizationName,
      profileDataLoaded,
      organizationList,
    },
    previousContext
  ) => {
    if (
      previousContext !== undefined &&
      (postAsOrganization !== previousContext.postAsOrganization ||
        organizationName !== previousContext.organizationName)
    ) {
      applyContextEmailVerificationDefault = true;
    }
    const previousReachState = getCreateConversationUpdatesReachState({
      mode: participationMode.value,
      override: conversationEmailUpdateEnabledOverride.value,
      configuration: selectedEmailUpdatesConfiguration.value,
    });
    const requestId = ++projectOptionsRequestId;
    isLoadingProjectOptions.value = false;
    if (
      previousContext !== undefined &&
      (isLoggedIn !== previousContext.isLoggedIn ||
        account !== previousContext.account ||
        postAsOrganization !== previousContext.postAsOrganization ||
        organizationName !== previousContext.organizationName)
    ) {
      clearProjectOptions();
      createListedPersonalProject.value = undefined;
      selectedProjectSlug.value = undefined;
      conversationEmailUpdateEnabledOverride.value = undefined;
    }

    if (!isLoggedIn) return;
    let organizationSlug: string | undefined;
    if (postAsOrganization) {
      if (!organizationName || !profileDataLoaded || !organizationList) {
        if (retry > 0) showNotifyMessage(t("organizationUnavailable"));
        return;
      }
      organizationSlug = resolveSelectedOrganizationSlug({
        organizationIdentifier: organizationName,
        organizationList,
      });
      if (organizationSlug === undefined) {
        clearProjectOptions();
        showNotifyMessage(t("organizationUnavailable"));
        return;
      }
      if (organizationSlug !== organizationName) {
        postAs.value = {
          postAsOrganization: true,
          organizationName: organizationSlug,
        };
        return;
      }
    }

    let response: GetConversationCreateProjectOptionsResponse;
    isLoadingProjectOptions.value = true;
    try {
      response = await fetchConversationCreateProjectOptions({
        postAsOrganizationSlug: organizationSlug,
      });
    } catch (error) {
      if (
        (postAsOrganization || retry > 0) &&
        requestId === projectOptionsRequestId
      ) {
        handleAxiosErrorStatusCodes({
          axiosErrorCode: classifyApiError(error).code,
          defaultMessage: t("organizationUnavailable"),
        });
      }
      return;
    } finally {
      if (requestId === projectOptionsRequestId)
        isLoadingProjectOptions.value = false;
    }
    if (requestId !== projectOptionsRequestId) {
      return;
    }

    if (!response.success) {
      clearProjectOptions();
      showProjectTargetFailure(response.reason);
      return;
    }

    newProject.value = response.newProject;
    suggestedProjectSlug.value = response.suggestedProjectSlug;
    conversationCreateProjectOptions.value = response.projectList;
    if (
      (selectedProjectSlug.value !== undefined &&
        !selectedProjectOption.value) ||
      (createListedPersonalProject.value && !newProject.value)
    ) {
      showNotifyMessage(tProject("projectUnavailableError"));
    }
    noProjectEmailUpdates.value = response.noProjectEmailUpdates;
    applyEmailVerificationDefault(selectedEmailUpdatesConfiguration.value);
    showReachWarningForTransition({
      previous: previousReachState,
      next: getCreateConversationUpdatesReachState({
        mode: participationMode.value,
        override: conversationEmailUpdateEnabledOverride.value,
        configuration: selectedEmailUpdatesConfiguration.value,
      }),
    });
  },
  { immediate: true }
);

function clearProjectOptions(): void {
  conversationCreateProjectOptions.value = [];
  noProjectEmailUpdates.value = undefined;
  newProject.value = undefined;
  suggestedProjectSlug.value = undefined;
}

watch(
  [
    () => postAs.value.postAsOrganization,
    () => postAs.value.organizationName,
    destinationSlug,
  ],
  () => {
    conversationEmailUpdateEnabledOverride.value = undefined;
  }
);

function showProjectTargetFailure(reason: ProjectTargetFailureReason): void {
  if (reason === "organization_not_available") {
    showNotifyMessage(
      postAs.value.postAsOrganization
        ? t("organizationUnavailable")
        : tProject("projectUnavailableError")
    );
    return;
  }

  if (reason === "missing_conversation_create_capability") {
    showNotifyMessage(t("missingProjectCreateCapability"));
  }
}

function hasForwardSeedEntry(): boolean {
  return isHistoryPathEqual({
    historyPath: window.history.state?.forward,
    expectedPath: "/conversation/new/seed/",
  });
}

function normalizeCreateHistoryState(): void {
  if (!hasForwardSeedEntry()) {
    return;
  }

  router.options.history.replace(router.options.history.location, {
    ...router.options.history.state,
    forward: null,
  });
}

function onLoginCallback() {
  // Unlock route to prevent ExitRoutePrompt from showing
  // The user already saw "Your draft will be restored" in the login dialog
  routeGuardRef.value?.unlockRoute();
}

function scrollToTitleInput() {
  setTimeout(function () {
    titleInputRef.value?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, 100);
}

function validateSubmission(): {
  isValid: boolean;
  errorField?: ValidationErrorField;
} {
  if (conversationDraft.value.importSettings.importType === "polis-url") {
    const polisValidation = validatePolisUrl();
    if (!polisValidation.success) {
      return { isValid: false, errorField: "polisUrl" };
    }
  } else if (
    conversationDraft.value.importSettings.importType === "csv-import"
  ) {
    // CSV validation is handled by the PolisCsvUpload component
    if (!polisCsvUploadRef.value?.isValid()) {
      return { isValid: false };
    }
  } else {
    const validation = validateForReview();
    if (!validation.isValid) {
      return {
        isValid: false,
        errorField: validation.firstErrorField,
      };
    }
  }
  return { isValid: true };
}

function handleValidationError(errorField: ValidationErrorField): void {
  switch (errorField) {
    case "title":
      scrollToTitleInput();
      break;
    case "body":
      validateBodyField();
      // Body validation errors are handled inline in the editor
      break;
    case "polisUrl":
      validatePolisUrl();
      scrollToPolisUrlInput();
      break;
  }
}

function scrollToPolisUrlInput() {
  setTimeout(function () {
    polisUrlInputRef.value?.$el?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, 100);
}

function scrollToCsvUpload() {
  setTimeout(function () {
    polisCsvUploadRef.value?.$el?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, 100);
}

async function handleImportSubmission(isIndexed: boolean): Promise<void> {
  const requester = userId.value;
  if (conversationDraft.value.importSettings.importType === "csv-import") {
    const files = polisCsvUploadRef.value?.getFiles();
    if (!files?.summary || !files?.comments || !files?.votes) {
      handleAxiosErrorStatusCodes({
        axiosErrorCode: "ERR_BAD_REQUEST",
        defaultMessage: t("missingRequiredCsvFiles"),
      });
      return;
    }

    try {
      const response = await importConversationFromCsv({
        summaryFile: files.summary,
        commentsFile: files.comments,
        votesFile: files.votes,
        projectSlug: destinationSlug.value,
        createListedPersonalProject: createListedPersonalProject.value,
        postAsOrganizationSlug: conversationDraft.value.postAs.organizationName,
        isIndexed,
        participationMode: conversationDraft.value.participationMode,
        aiLabelingEnabled: conversationDraft.value.aiLabelingEnabled,
        preferredOpinionGroupCount:
          conversationDraft.value.preferredOpinionGroupCount,
      });

      if (!isLoggedIn.value || requester !== userId.value) return;
      if (!response.success) {
        showProjectTargetFailure(response.reason);
        return;
      }

      recordAcceptedImport(response.importSlugId);
      resetDraft();
      isNavigatingAway.value = true;
      await router.replace({
        name: "/conversation/import/[importSlugId]",
        params: { importSlugId: response.importSlugId },
      });
    } catch (error: unknown) {
      const axiosError = classifyApiError(error);
      handleAxiosErrorStatusCodes({
        axiosErrorCode: axiosError.code,
        defaultMessage: t("csvImportError"),
      });
    }
  } else {
    const response = await importConversation({
      polisUrl: conversationDraft.value.importSettings.polisUrl,
      projectSlug: destinationSlug.value,
      createListedPersonalProject: createListedPersonalProject.value,
      postAsOrganizationSlug: conversationDraft.value.postAs.organizationName,
      isIndexed,
      participationMode: conversationDraft.value.participationMode,
      aiLabelingEnabled: conversationDraft.value.aiLabelingEnabled,
      preferredOpinionGroupCount:
        conversationDraft.value.preferredOpinionGroupCount,
    });

    if (!isLoggedIn.value || requester !== userId.value) return;
    if (response.status === "success") {
      if (!response.data.success) {
        showProjectTargetFailure(response.data.reason);
        return;
      }

      recordAcceptedImport(response.data.importSlugId);
      resetDraft();
      isNavigatingAway.value = true;
      await router.replace({
        name: "/conversation/import/[importSlugId]",
        params: { importSlugId: response.data.importSlugId },
      });
    } else {
      handleAxiosErrorStatusCodes({
        axiosErrorCode: response.code,
        defaultMessage: t("polisImportError"),
      });
    }
  }
}

async function handleRegularSubmission(): Promise<void> {
  routeGuardRef.value?.unlockRoute();
  isNavigatingAway.value = true;
  await nextTick();
  await router.push({
    name: "/conversation/new/seed/",
  });
}

async function onSubmit(): Promise<void> {
  if (!isLoggedIn.value) {
    showLoginDialog.value = true;
    return;
  }
  if (selectedProjectVisibility.value === undefined) {
    projectOptionsRetry.value++;
    return;
  }

  const validation = validateSubmission();
  if (!validation.isValid) {
    if (validation.errorField) {
      handleValidationError(validation.errorField);
    } else if (
      conversationDraft.value.importSettings.importType === "csv-import"
    ) {
      // CSV validation failed - scroll to the upload component
      scrollToCsvUpload();
    }
    return;
  }

  if (conversationDraft.value.importSettings.importType === null) {
    const reachState = getCreateConversationUpdatesReachState({
      mode: participationMode.value,
      override: conversationEmailUpdateEnabledOverride.value,
      configuration: selectedEmailUpdatesConfiguration.value,
    });
    const warningMode = getUnacknowledgedPartialEmailReachWarning({
      state: reachState,
      acknowledgedState: acknowledgedPartialEmailReachState.value,
    });
    if (warningMode !== undefined) {
      partialEmailReachWarningMode.value = warningMode;
      return;
    }
  }

  isSubmitButtonLoading.value = true;
  try {
    const isIndexed =
      selectedProjectVisibility.value === "listed" && !isPrivate.value;
    createListedPersonalProject.value =
      destinationSlug.value === undefined && !postAs.value.postAsOrganization
        ? true
        : undefined;
    if (conversationDraft.value.importSettings.importType !== null) {
      await handleImportSubmission(isIndexed);
      if (!isNavigatingAway.value) projectOptionsRetry.value++;
    } else {
      selectedProjectSlug.value = destinationSlug.value;
      isPrivate.value = !isIndexed;
      await handleRegularSubmission();
    }
  } finally {
    isSubmitButtonLoading.value = false;
  }
}

onMounted(() => {
  normalizeCreateHistoryState();
});
</script>

<style scoped lang="scss">
.title-editor,
.editor-style {
  border: 1px solid #e0e0e0;
  border-radius: 6px;
}

.editor-style {
  margin-bottom: 2rem;
  font-size: 1rem;
}

.cardBackground {
  background-color: white;
}

.organizationSection {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.organizationFlexList {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.contentFlexStyle {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.container {
  display: flex;
  flex-direction: column;
  gap: 2rem;
  padding-top: 0.5rem;
  padding-bottom: 8rem;
}

.titleErrorMessage {
  display: flex;
  align-items: center;
  color: $negative;
  font-size: 0.9rem;
}

.titleErrorIcon {
  font-size: 1rem;
  margin-right: 0.5rem;
}

.large-text-input :deep(.q-field__control) {
  font-size: 1.2rem;
}

.large-text-input :deep(.q-field__native) {
  font-weight: var(--font-weight-medium);
  line-height: 1.5;
}

.github-config-section {
  background: white;
  border-radius: 20px;
  padding: 1rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.github-config-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: var(--font-weight-medium);
  font-size: 0.95rem;
  color: #24292f;
}

.github-config-fields {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.github-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.github-field-label {
  font-size: 0.8rem;
  font-weight: var(--font-weight-medium);
  color: $color-text-weak;
}

.github-field-input {
  border: 1px solid #d8d6de;
  border-radius: 8px;
  padding: 0.5rem 0.75rem;
  font-size: 0.9rem;
  font-family: inherit;
  outline: none;
  transition: border-color 0.2s;

  &:focus {
    border-color: $primary;
  }
}
</style>
