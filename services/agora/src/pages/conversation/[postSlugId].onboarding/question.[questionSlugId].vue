<template>
  <ConversationOnboardingLayout
    :sheet="sheet"
    :back-callback="() => navigateOnce(goToPreviousQuestion)"
    :close-callback="() => navigateOnce(handleBackToConversation)"
  >
    <PageLoadingSpinner
      v-if="
        isInitialLoading ||
        (question === undefined && isRefreshingSurvey) ||
        surveyStatus?.surveyGate.hasSurvey === false
      "
    />

    <ErrorRetryBlock
      v-else-if="hasLoadError || question === undefined"
      :title="t('failedToLoadSurveyTitle')"
      :retry-label="t('tryAgainLabel')"
      @retry="refetchAll"
    />

    <StepperLayout
      v-else-if="question !== undefined"
      :fixed-navigation="true"
      :submit-call-back="() => navigateOnce(handleContinue)"
      :current-step="currentSurveyStep"
      :total-steps="surveyStepTotal"
      :enable-next-button="canNavigateForward"
      :show-next-button="true"
      :show-loading-button="isBusy"
      density="compact"
    >
      <template #header>
        <div class="survey-progress">{{ progressLabel }}</div>
      </template>

      <template #body="{ navigationElement }">
        <div class="survey-card">
          <q-banner v-if="needsReview" role="alert" class="bg-grey-2">
            {{ t("surveyChangedMessage") }}
            <div v-if="question.currentAnswer">
              {{ summary("questionStatusSaved") }}
            </div>
            <SurveyAnswerReviewItem
              :key="reviewVersion"
              :conversation-slug-id="conversationSlugId"
              :question="question"
              :source-language-code="conversationSourceLanguageCode"
              :status-label="
                question.isPassed
                  ? summary('questionStatusPassed')
                  : summary('questionStatusNotAnswered')
              "
              :edit-label="summary('editAnswerLabel')"
              @edit="acknowledgeReview"
            />
          </q-banner>
          <div class="survey-card__prompt-row">
            <h1 class="survey-card__prompt">{{ displayedQuestionText }}</h1>

            <q-chip
              v-if="question.isStale"
              dense
              color="warning"
              text-color="black"
              :label="t('needsUpdateLabel')"
            />
            <q-chip
              v-else-if="isQuestionRequired"
              dense
              color="primary"
              text-color="white"
              :label="t('requiredLabel')"
            />
            <q-chip
              v-else
              dense
              color="grey-3"
              text-color="black"
              :label="t('optionalLabel')"
            />
          </div>

          <ContentTranslationControl
            v-if="displayedSurveyQuestionTranslationPreview !== undefined"
            v-model="surveyQuestionTranslationMode"
            :source-language-label="
              displayedSurveyQuestionTranslationPreview.sourceLanguageLabel
            "
            :translation-status="
              displayedSurveyQuestionTranslationPreview.translationStatus
            "
            class="survey-card__translation-control"
          />

          <div class="survey-card__copy-stack">
            <div class="survey-card__privacy-note">
              <span v-if="question.scope === 'project'">{{
                t("projectScope")
              }}</span>
              {{ t("exportNotice") }}
              <SpaLink
                :to="{ name: '/legal/privacy/' }"
                target="_blank"
                rel="noopener noreferrer"
                >{{ settings("privacyPolicy") }}</SpaLink
              >
            </div>
            <div v-if="questionDescription" class="survey-card__description">
              {{ questionDescription }}
            </div>

            <div
              v-if="showPublicAggregateSuppressionNotice"
              class="survey-card__privacy-note"
            >
              {{ t("publicAggregateSuppressionNotice") }}
            </div>
          </div>

          <SurveyChoiceInput
            :key="question.questionSlugId"
            v-model:option-text-values="optionTextValues"
            :disabled="isBusy || !isDraftReady || needsReview"
            :choice-display="question.choiceDisplay"
            :is-multiple-selection="!isSingleSelectionQuestion"
            :is-required="isQuestionRequired"
            :options="choiceOptions"
            :selected-single-option-slug-id="selectedSingleOptionSlugId"
            :selected-multi-option-slug-ids="selectedMultiOptionSlugIds"
            :select-option-label="t('selectOptionLabel')"
            :max-selections="question.constraints.maxSelections"
            :popup-bottom-boundary="navigationElement"
            density="compact"
            @update:selected-single-option-slug-id="
              selectedSingleOptionSlugId = $event
            "
            @update:selected-multi-option-slug-ids="
              selectedMultiOptionSlugIds = $event
            "
          />
        </div>
      </template>
    </StepperLayout>
  </ConversationOnboardingLayout>
</template>

<script setup lang="ts">
import { useQueryClient } from "@tanstack/vue-query";
import { isAxiosError } from "axios";
import StepperLayout from "src/components/onboarding/layouts/StepperLayout.vue";
import SurveyAnswerReviewItem from "src/components/survey/SurveyAnswerReviewItem.vue";
import SurveyChoiceInput from "src/components/survey/SurveyChoiceInput.vue";
import ContentTranslationControl from "src/components/translation/ContentTranslationControl.vue";
import ErrorRetryBlock from "src/components/ui/ErrorRetryBlock.vue";
import PageLoadingSpinner from "src/components/ui/PageLoadingSpinner.vue";
import SpaLink from "src/components/ui-library/SpaLink.vue";
import { useConversationOnboardingCompletion } from "src/composables/conversation/useConversationOnboardingCompletion";
import { useConversationOnboardingExit } from "src/composables/conversation/useConversationOnboardingExit";
import { useConversationOnboardingRoute } from "src/composables/conversation/useConversationOnboardingRoute";
import { useConversationSurveyState } from "src/composables/conversation/useConversationSurveyState";
import { useSurveyAnswerDraft } from "src/composables/conversation/useSurveyAnswerDraft";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import ConversationOnboardingLayout from "src/layouts/ConversationOnboardingLayout.vue";
import { settingsTranslations } from "src/pages/settings/index.i18n";
import type {
  ConversationParticipationRejection,
  SurveyAnswerSaveResponse,
} from "src/shared/types/dto";
import {
  type SurveyFormData,
  useSurveyAnswerSaveMutation,
} from "src/utils/api/survey/useSurveyQueries";
import { useGoBackButtonHandler } from "src/utils/nav/goBackButton";
import { useViewerQueryScope } from "src/utils/query/viewerScope";
import { getSingleRouteParam } from "src/utils/router/params";
import { isSurveyAnswerSubmittable } from "src/utils/survey/answer";
import { isSingleSelectionChoiceQuestion } from "src/utils/survey/config";
import {
  getConversationOnboardingStepPath,
  getConversationPath,
  getConversationSurveyCompletePath,
  getConversationSurveyContinuePath,
  getConversationSurveyOnboardingPath,
  getConversationSurveyQuestionPath,
  getConversationSurveySummaryPath,
} from "src/utils/survey/navigation";
import { getConversationLanguageSettingSourceLanguageCode } from "src/utils/translation/contentTranslation";
import { useSurveyQuestionDisplayContent } from "src/utils/translation/useSurveyQuestionDisplayContent";
import type { DismissalController } from "src/utils/ui/dismissalController";
import { useNotify } from "src/utils/ui/notify";
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";

import {
  type ConversationSurveyQuestionTranslations,
  conversationSurveyQuestionTranslations,
} from "./question.[questionSlugId].i18n";
import { conversationSurveySummaryTranslations } from "./summary.i18n";

type SurveyFormQuestion = SurveyFormData["questions"][number];
type SurveyDraftSaveResult =
  | { kind: "unchanged" }
  | { kind: "cancelled" }
  | {
      kind: "saved";
      response: Extract<SurveyAnswerSaveResponse, { success: true }>;
    }
  | {
      kind: "blocked";
      response: ConversationParticipationRejection;
    }
  | {
      kind: "changed";
      response: Extract<SurveyAnswerSaveResponse, { reason: "survey_changed" }>;
    }
  | { kind: "failed" };

defineProps<{ sheet: DismissalController }>();
const router = useRouter();
const queryClient = useQueryClient();
const { route, routeConversationSlugId, routeContext } =
  useConversationOnboardingRoute();
const { safeNavigateBack } = useGoBackButtonHandler();
const { showNotifyMessage } = useNotify();
const { exitToConversation } = useConversationOnboardingExit();
const { completeOnboarding } = useConversationOnboardingCompletion();
const { t: settings } = useComponentI18n(settingsTranslations);
const { t: summary } = useComponentI18n(conversationSurveySummaryTranslations);
const { t } = useComponentI18n<ConversationSurveyQuestionTranslations>(
  conversationSurveyQuestionTranslations
);

const {
  conversationData,
  conversationSlugId,
  surveyStatus,
  surveyForm,
  surveyStepTotal,
  isInitialLoading,
  isRefreshingSurvey,
  hasLoadError,
  refetchAll,
} = useConversationSurveyState({
  conversationSlugId: routeConversationSlugId,
});

const saveMutation = useSurveyAnswerSaveMutation({ conversationSlugId });

const routeQuestionSlugId = computed(() => {
  return getSingleRouteParam(
    "questionSlugId" in route.params ? route.params.questionSlugId : undefined
  );
});

const questionIndex = computed(() => {
  return (
    surveyForm.value?.questions.findIndex((questionItem) => {
      return questionItem.questionSlugId === routeQuestionSlugId.value;
    }) ?? -1
  );
});

const question = computed<SurveyFormQuestion | undefined>(() => {
  if (questionIndex.value < 0) {
    return undefined;
  }

  return surveyForm.value?.questions[questionIndex.value];
});

const conversationSourceLanguageCode = computed(() => {
  const metadata = conversationData.value?.metadata;
  if (metadata === undefined) {
    return undefined;
  }

  return getConversationLanguageSettingSourceLanguageCode({
    contentLanguageMetadata: metadata.contentLanguageMetadata,
    languageSetting: metadata.languageSetting,
  });
});
const originalQuestionContent = computed(() => {
  const currentQuestion = question.value;
  return {
    questionText: currentQuestion?.questionText ?? "",
    options:
      currentQuestion?.options.map((option) => ({
        optionSlugId: option.optionSlugId,
        optionText: option.optionText,
      })) ?? [],
  };
});
const {
  displayedContent: displayedQuestionContent,
  translationPreview: displayedSurveyQuestionTranslationPreview,
  translationMode: surveyQuestionTranslationMode,
} = useSurveyQuestionDisplayContent({
  conversationSlugId,
  questionSlugId: routeQuestionSlugId,
  originalContent: originalQuestionContent,
  sourceLanguageCode: conversationSourceLanguageCode,
  displayContent: computed(() => question.value?.displayContent),
});

const isQuestionRequired = computed(() => {
  return question.value?.isRequired === true;
});

const previousQuestionSlugId = computed(() => {
  if (questionIndex.value <= 0) {
    return undefined;
  }

  return surveyForm.value?.questions[questionIndex.value - 1]?.questionSlugId;
});

const nextQuestionSlugId = computed(() => {
  if (questionIndex.value < 0) {
    return undefined;
  }

  return surveyForm.value?.questions[questionIndex.value + 1]?.questionSlugId;
});

const viewerScope = useViewerQueryScope();
const reviewVersion = computed(() => {
  const form = surveyForm.value;
  return form?.reviewToken ?? JSON.stringify(form?.currentRevision);
});
const {
  selectedSingleOptionSlugId,
  selectedMultiOptionSlugIds,
  optionTextValues,
  draftAnswer,
  hasDraftChanged,
  isDraftReady,
  needsReview,
  acknowledgeReview,
} = useSurveyAnswerDraft({
  question,
  viewerUserId: () => viewerScope.value.userId,
  reviewVersion,
});

const choiceOptions = computed(() => {
  const currentQuestion = question.value;
  if (currentQuestion === undefined) {
    return [];
  }

  const displayedTextBySlugId = new Map(
    displayedQuestionContent.value.options.map((option) => [
      option.optionSlugId,
      option.optionText,
    ])
  );
  return currentQuestion.options.map((option) => ({
    label: displayedTextBySlugId.get(option.optionSlugId) ?? option.optionText,
    value: option.optionSlugId,
    allowsText: option.allowsText === true,
  }));
});

const displayedQuestionText = computed(
  () => displayedQuestionContent.value.questionText
);

const canNavigateForward = computed(() => {
  const currentQuestion = question.value;

  if (
    !isDraftReady.value ||
    needsReview.value ||
    currentQuestion === undefined
  ) {
    return false;
  }
  if (draftAnswer.value === undefined) {
    return !isQuestionRequired.value || currentQuestion.isCurrentAnswerValid;
  }

  return isSurveyAnswerSubmittable({
    question: currentQuestion,
    answer: draftAnswer.value,
  });
});

const isBusy = ref(false);

const currentSurveyStep = computed(() => {
  return questionIndex.value + 3;
});

const progressLabel = computed(() => {
  const totalQuestions = surveyForm.value?.questions.length ?? 0;

  return t("questionProgress", {
    current: questionIndex.value + 1,
    total: totalQuestions,
  });
});

const questionDescription = computed(() => {
  const currentQuestion = question.value;

  if (currentQuestion === undefined) {
    return "";
  }
  if (isSingleSelectionChoiceQuestion({ question: currentQuestion })) {
    return isQuestionRequired.value
      ? t("chooseOneOptionDescription")
      : t("chooseZeroOrOneOptionDescription");
  }

  if (!isQuestionRequired.value) {
    if (currentQuestion.constraints.maxSelections !== undefined) {
      return t("optionalMultiChoiceBetweenDescription", {
        min: currentQuestion.constraints.minSelections,
        max: currentQuestion.constraints.maxSelections,
      });
    }

    return t("optionalMultiChoiceAtLeastDescription", {
      min: currentQuestion.constraints.minSelections,
    });
  }

  if (currentQuestion.constraints.maxSelections !== undefined) {
    return t("multiChoiceBetweenDescription", {
      min: currentQuestion.constraints.minSelections,
      max: currentQuestion.constraints.maxSelections,
    });
  }

  return t("multiChoiceAtLeastDescription", {
    min: currentQuestion.constraints.minSelections,
  });
});

const showPublicAggregateSuppressionNotice = computed(() => {
  const currentQuestion = question.value;
  if (currentQuestion === undefined) {
    return false;
  }

  return currentQuestion.isPublicAggregateSuppressionEnabled;
});

const isSingleSelectionQuestion = computed(() => {
  const currentQuestion = question.value;
  if (currentQuestion === undefined) {
    return false;
  }

  return isSingleSelectionChoiceQuestion({ question: currentQuestion });
});

watch(
  [isInitialLoading, surveyForm, surveyStatus, question, isRefreshingSurvey],
  ([loading, formData, statusData, currentQuestion, refreshing]) => {
    if (loading || refreshing || statusData === undefined) {
      return;
    }
    if (!statusData.surveyGate.hasSurvey) {
      // Dismiss the obsolete screen, not claim eligibility from an absent form.
      void queryClient.invalidateQueries(
        { queryKey: ["participation-status", conversationSlugId.value] },
        { cancelRefetch: false }
      );
      void handleBackToConversation();
      return;
    }
    if (formData === undefined) return;
    if (!formData.surveyGate.hasSurvey) {
      void router.replace({
        path: getConversationPath({
          conversationSlugId: conversationSlugId.value,
          routeContext: routeContext.value,
        }),
      });
      return;
    }
    if (currentQuestion === undefined) {
      void router.replace({
        path: getConversationSurveyContinuePath({
          conversationSlugId: conversationSlugId.value,
          routeResolution: statusData.routeResolution,
          firstQuestionSlugId: formData.questions[0]?.questionSlugId,
          routeContext: routeContext.value,
        }),
      });
    }
  },
  { immediate: true }
);

async function handleBlockedReason(
  response: ConversationParticipationRejection
): Promise<void> {
  const status = response.participationStatus;
  if (status.status === "onboarding_required") {
    await router.replace({
      path: getConversationOnboardingStepPath({
        conversationSlugId: conversationSlugId.value,
        routeContext: routeContext.value,
        nextStep: status.nextStep,
      }),
    });
  } else {
    showNotifyMessage(t("conversationClosedMessage"));
    await handleBackToConversation();
  }
}

function getPreviousPath(): string {
  if (previousQuestionSlugId.value !== undefined) {
    return getConversationSurveyQuestionPath({
      conversationSlugId: conversationSlugId.value,
      questionSlugId: previousQuestionSlugId.value,
      routeContext: routeContext.value,
    });
  }

  return getConversationSurveyOnboardingPath({
    conversationSlugId: conversationSlugId.value,
    routeContext: routeContext.value,
  });
}

function getNextPath(): string {
  if (nextQuestionSlugId.value !== undefined) {
    return getConversationSurveyQuestionPath({
      conversationSlugId: conversationSlugId.value,
      questionSlugId: nextQuestionSlugId.value,
      routeContext: routeContext.value,
    });
  }

  return getConversationSurveySummaryPath({
    conversationSlugId: conversationSlugId.value,
    routeContext: routeContext.value,
  });
}

async function handleBackToConversation(): Promise<void> {
  await exitToConversation({
    conversationSlugId: conversationSlugId.value,
    routeContext: routeContext.value,
  });
}

async function goToPreviousQuestion(): Promise<void> {
  await safeNavigateBack({ path: getPreviousPath() });
}

async function saveCurrentDraftIfNeeded(
  isCurrentView: () => boolean
): Promise<SurveyDraftSaveResult> {
  const currentQuestion = question.value;
  const form = surveyForm.value;
  if (
    !canNavigateForward.value ||
    currentQuestion === undefined ||
    form === undefined
  ) {
    return { kind: "failed" };
  }

  if (
    !hasDraftChanged.value &&
    (currentQuestion.isCurrentAnswerValid || currentQuestion.isPassed)
  ) {
    return { kind: "unchanged" };
  }

  try {
    const response = await saveMutation.mutateAsync({
      questionSlugId: currentQuestion.questionSlugId,
      expectedQuestionSemanticVersion: currentQuestion.currentSemanticVersion,
      knownSurveyRevision: form.currentRevision,
      reviewToken: form.reviewToken,
      answer: draftAnswer.value ?? null,
    });
    if (response === undefined) return { kind: "cancelled" };
    if (!isCurrentView()) return { kind: "cancelled" };
    if (!response.success && response.reason === "survey_changed") {
      return { kind: "changed", response };
    }
    return response.success
      ? { kind: "saved", response }
      : { kind: "blocked", response };
  } catch (error) {
    if (!isCurrentView()) return { kind: "cancelled" };
    if (isAxiosError(error) && error.response?.status === 409) {
      showNotifyMessage(t("surveyChangedMessage"));
      await refetchAll();
      return { kind: "failed" };
    }
    showNotifyMessage(t("failedToSaveAnswerMessage"));
    return { kind: "failed" };
  }
}

async function navigateOnce(navigate: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  try {
    await navigate();
  } finally {
    isBusy.value = false;
  }
}

async function handleContinue(): Promise<void> {
  const originatingPath = route.fullPath;
  const isCurrentView = () => route.fullPath === originatingPath;
  const result = await saveCurrentDraftIfNeeded(isCurrentView);
  if (!isCurrentView()) return;
  if (result.kind === "failed" || result.kind === "cancelled") return;
  if (result.kind === "changed") {
    const response = result.response;
    showNotifyMessage(t("surveyChangedMessage"));
    if (response.recovery.kind === "no_survey") {
      await handleBackToConversation();
    } else {
      await router.replace({
        path: getConversationSurveyContinuePath({
          conversationSlugId: conversationSlugId.value,
          routeContext: routeContext.value,
          routeResolution: response.recovery.routeResolution,
          firstQuestionSlugId:
            response.recovery.form.questions[0]?.questionSlugId,
        }),
      });
    }
    return;
  }
  if (result.kind === "blocked") {
    await handleBlockedReason(result.response);
    return;
  }

  const gate =
    result.kind === "saved"
      ? result.response.surveyGate
      : surveyStatus.value?.surveyGate;
  const justCompleted =
    result.kind === "saved" && result.response.justCompleted;
  const isLastQuestion = nextQuestionSlugId.value === undefined;
  if (justCompleted || (isLastQuestion && gate?.status === "complete_valid")) {
    if (
      result.kind === "saved" &&
      result.response.participationStatus.status === "onboarding_required" &&
      result.response.participationStatus.nextStep.kind === "email_updates"
    ) {
      await router.push({
        path: getConversationSurveyCompletePath({
          conversationSlugId: conversationSlugId.value,
          routeContext: routeContext.value,
        }),
      });
      return;
    }
    await completeOnboarding({
      conversationSlugId: conversationSlugId.value,
      routeContext: routeContext.value,
    });
    return;
  }

  await router.push({ path: getNextPath() });
}
</script>

<style scoped lang="scss">
.survey-progress {
  color: $color-text-weak;
  font-size: 0.85rem;
}

.survey-card {
  display: flex;
  flex-direction: column;
  gap: clamp(0.7rem, 1.6dvh, 1rem);
}

.survey-card__prompt-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
}

.survey-card__prompt {
  margin: 0;
  letter-spacing: normal;
  font-size: 1.1rem;
  font-weight: 600;
  line-height: 1.4;
  color: black;
}

.survey-card__description {
  color: #4b5563;
  font-size: 0.95rem;
}

.survey-card__copy-stack {
  align-items: baseline;
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.5rem;
}

.survey-card__privacy-note {
  color: #6b7280;
  font-size: 0.8rem;
  line-height: 1.35;
}
</style>
