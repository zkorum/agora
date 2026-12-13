<template>
  <ConversationOnboardingLayout
    :sheet="sheet"
    :back-callback="handleDismiss"
    :close-callback="handleDismiss"
  >
    <ErrorRetryBlock
      v-if="pendingCheck !== undefined"
      compact
      :title="t('emailUpdateConfirmationError')"
      :retry-label="t('retryLabel')"
      @retry="handleContinue"
    />
    <ErrorRetryBlock
      v-else-if="participationStatus.status === 'unavailable'"
      compact
      :title="t('emailUpdateSummaryLoadError')"
      :retry-label="t('retryLabel')"
      @retry="statusQuery.refetch()"
    />
    <ConversationEmailUpdateOnboardingStep
      v-else
      v-model:conversation-updates-checked="conversationUpdatesChecked"
      :title="t('emailUpdateTitle')"
      :description="t('emailUpdateDescription')"
      :show-conversation-updates-preference="onboardingAction !== undefined"
      :scope-kind="conversationUpdateScopeKind"
      :is-saving="isBusy"
      @continue="handleContinue"
    />
  </ConversationOnboardingLayout>
</template>

<script setup lang="ts">
import { emailUpdateResumeNotificationTranslations } from "src/components/conversationUpdates/emailUpdateResumeNotification.i18n";
import ConversationEmailUpdateOnboardingStep from "src/components/onboarding/ConversationEmailUpdateOnboardingStep.vue";
import ErrorRetryBlock from "src/components/ui/ErrorRetryBlock.vue";
import { useConversationOnboardingExit } from "src/composables/conversation/useConversationOnboardingExit";
import { useConversationOnboardingRoute } from "src/composables/conversation/useConversationOnboardingRoute";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import ConversationOnboardingLayout from "src/layouts/ConversationOnboardingLayout.vue";
import type { ConversationOnboardingPreferenceSaveRequest } from "src/shared/types/dto";
import { useAuthenticationStore } from "src/stores/authentication";
import { useInvalidateParticipationAfterPreference } from "src/utils/api/conversationUpdates/useConversationEmailUpdateQueries";
import { useParticipationStatusQuery } from "src/utils/api/participation/useParticipationStatusQuery";
import { useSaveOnboardingPreference } from "src/utils/api/participation/useSaveOnboardingPreference";
import { getConversationSurveyVerifyPath } from "src/utils/survey/navigation";
import type { DismissalController } from "src/utils/ui/dismissalController";
import { useNotify } from "src/utils/ui/notify";
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";

import { conversationEmailUpdateOnboardingTranslations } from "./complete.i18n";

defineProps<{ sheet: DismissalController }>();
const router = useRouter();
const { t } = useComponentI18n(conversationEmailUpdateOnboardingTranslations);
const { t: tResume } = useComponentI18n(
  emailUpdateResumeNotificationTranslations
);
const { exitToConversation } = useConversationOnboardingExit();
const auth = useAuthenticationStore();
const {
  route,
  routeConversationSlugId: conversationSlugId,
  routeContext,
} = useConversationOnboardingRoute();
const statusQuery = useParticipationStatusQuery(conversationSlugId);
const { participationStatus } = statusQuery;
const { savePreference, checkPreference } = useSaveOnboardingPreference();
const invalidateOtherParticipation =
  useInvalidateParticipationAfterPreference();
const { showNotifyMessage } = useNotify();
const conversationUpdatesChecked = ref(true);
const isSaving = ref(false);
const pendingCheck = ref<ConversationOnboardingPreferenceSaveRequest>();
const onboardingAction = computed(() => {
  const status = participationStatus.value;
  return status.status === "onboarding_required" &&
    status.nextStep.kind === "email_updates"
    ? status.nextStep.action
    : undefined;
});
const conversationUpdateScopeKind = computed(() =>
  onboardingAction.value?.operation === "set_project_preference"
    ? "project"
    : "no-project"
);
const isBusy = computed(
  () => isSaving.value || participationStatus.value.status === "checking"
);

const onboardingActionKey = computed(() => {
  const action = onboardingAction.value;
  return action === undefined
    ? undefined
    : JSON.stringify([
        auth.userId,
        action.operation,
        action.operation === "set_project_preference"
          ? action.projectSlug
          : undefined,
        action.conversationSlugId,
      ]);
});
watch(
  onboardingActionKey,
  () => {
    pendingCheck.value = undefined;
    conversationUpdatesChecked.value =
      onboardingAction.value?.initialEnabled ?? true;
  },
  { immediate: true }
);

async function advance(): Promise<void> {
  await router.replace({
    path: getConversationSurveyVerifyPath({
      conversationSlugId: conversationSlugId.value,
      routeContext: routeContext.value,
    }),
  });
}

async function handleContinue(): Promise<void> {
  if (isBusy.value) return;
  const action = onboardingAction.value;
  if (action === undefined) {
    if (participationStatus.value.status !== "unavailable") await advance();
    return;
  }
  const originatingPath = route.fullPath;
  const originatingSlugId = conversationSlugId.value;
  const originatingUserId = auth.userId;
  const originatingAction = onboardingActionKey.value;
  const request: ConversationOnboardingPreferenceSaveRequest =
    pendingCheck.value ??
    (action.operation === "set_project_preference"
      ? {
          operation: action.operation,
          projectSlug: action.projectSlug,
          conversationSlugId: action.conversationSlugId,
          enabled: conversationUpdatesChecked.value,
        }
      : {
          operation: action.operation,
          conversationSlugId: action.conversationSlugId,
          enabled: conversationUpdatesChecked.value,
        });
  isSaving.value = true;
  try {
    const response =
      pendingCheck.value === undefined
        ? await savePreference(request)
        : await checkPreference(request);
    if (response === undefined) return;
    if (response === "unconfirmed") {
      if (
        route.fullPath === originatingPath &&
        onboardingActionKey.value === originatingAction
      )
        pendingCheck.value = request;
      return;
    }
    pendingCheck.value = undefined;
    if (
      response === "not_saved" ||
      (response !== "confirmed" && !response.success)
    ) {
      if (route.fullPath !== originatingPath) return;
      // A concurrent preference or disabled updates can retire this step.
      const refreshed = await statusQuery.refetch();
      if (
        route.fullPath !== originatingPath ||
        auth.userId !== originatingUserId
      )
        return;
      if (!refreshed.isError && onboardingAction.value === undefined) {
        await advance();
        return;
      }
      showNotifyMessage({
        message: t("emailUpdatePreferenceSaveError"),
        force: true,
      });
      return;
    }
    const result = response === "confirmed" ? undefined : response.result;
    invalidateOtherParticipation({
      result,
      preserveConversationSlugId: originatingSlugId,
    });
    if (route.fullPath !== originatingPath) return;
    if (
      result !== undefined &&
      result.operation !== "set_global_pause" &&
      result.globalResumed
    ) {
      showNotifyMessage({
        message: tResume("preferenceSavedAndGlobalResumed"),
        force: true,
      });
    }
    await advance();
  } finally {
    isSaving.value = false;
  }
}

async function handleDismiss(): Promise<void> {
  if (isSaving.value) return;
  await exitToConversation({
    conversationSlugId: conversationSlugId.value,
    routeContext: routeContext.value,
  });
}
</script>
