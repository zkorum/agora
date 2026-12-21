import type { SurveyQuestionFormItem } from "src/shared/types/zod";
import {
  areSurveyAnswersEqual,
  getSurveyWriteIn,
  normalizeSurveyAnswer,
} from "src/utils/survey/answer";
import { isSingleSelectionChoiceQuestion } from "src/utils/survey/config";
import {
  computed,
  type MaybeRefOrGetter,
  ref,
  shallowRef,
  toValue,
  watch,
} from "vue";

export function useSurveyAnswerDraft({
  question,
  viewerUserId,
  reviewVersion,
}: {
  question: MaybeRefOrGetter<SurveyQuestionFormItem | undefined>;
  viewerUserId: MaybeRefOrGetter<string | undefined>;
  reviewVersion: MaybeRefOrGetter<string | undefined>;
}) {
  const selectedSingleOptionSlugId = ref<string | null>(null);
  const selectedMultiOptionSlugIds = ref<string[]>([]);
  const optionTextValues = ref<Record<string, string>>({});
  const hydratedQuestion = shallowRef<SurveyQuestionFormItem>();
  const reviewedVersion = ref<string>();

  function clearDraft(): void {
    selectedSingleOptionSlugId.value = null;
    selectedMultiOptionSlugIds.value = [];
    optionTextValues.value = {};
  }

  function buildDraft(currentQuestion: SurveyQuestionFormItem) {
    return normalizeSurveyAnswer({
      question: currentQuestion,
      selectedSingleOptionSlugId: selectedSingleOptionSlugId.value,
      selectedMultiOptionSlugIds: selectedMultiOptionSlugIds.value,
      optionTextValues: optionTextValues.value,
    });
  }
  const draftAnswer = computed(() => {
    const currentQuestion = toValue(question);
    return currentQuestion === undefined
      ? undefined
      : buildDraft(currentQuestion);
  });
  const hasDraftChanged = computed(() => {
    const currentQuestion = toValue(question);
    return (
      hydratedQuestion.value !== undefined &&
      currentQuestion !== undefined &&
      !areSurveyAnswersEqual({
        left: currentQuestion.currentAnswer,
        right: draftAnswer.value,
      })
    );
  });
  const isDraftReady = computed(
    () =>
      hydratedQuestion.value !== undefined && toValue(question) !== undefined
  );
  const needsReview = computed(
    () => isDraftReady.value && reviewedVersion.value !== toValue(reviewVersion)
  );

  function acknowledgeReview() {
    reviewedVersion.value = toValue(reviewVersion);
  }

  function refreshWriteIns({
    previous,
    current,
  }: {
    previous: SurveyQuestionFormItem;
    current: SurveyQuestionFormItem;
  }) {
    const selected = new Set(draftAnswer.value?.optionSlugIds);
    const texts = new Map<string, string>();
    for (const { optionSlugId: id, allowsText } of current.options) {
      if (!allowsText || !selected.has(id)) continue;
      const draft = getSurveyWriteIn({
        values: optionTextValues.value,
        optionSlugId: id,
      });
      const original = getSurveyWriteIn({
        values: previous.currentAnswer?.optionTextValues,
        optionSlugId: id,
      });
      const text =
        (draft?.trim() || undefined) === original
          ? getSurveyWriteIn({
              values: current.currentAnswer?.optionTextValues,
              optionSlugId: id,
            })
          : draft;
      if (text !== undefined) texts.set(id, text);
    }
    optionTextValues.value = Object.fromEntries(texts);
  }

  watch(
    computed(() => ({
      question: toValue(question),
      viewerUserId: toValue(viewerUserId),
      reviewVersion: toValue(reviewVersion),
    })),
    (current, previous) => {
      const currentQuestion = current.question;
      if (
        previous !== undefined &&
        current.viewerUserId !== previous.viewerUserId
      ) {
        hydratedQuestion.value = undefined;
        reviewedVersion.value = undefined;
        clearDraft();
        if (currentQuestion === previous.question) return;
      }
      const previousQuestion = hydratedQuestion.value;
      if (currentQuestion === undefined) return;
      if (
        previousQuestion !== undefined &&
        currentQuestion.questionSlugId === previousQuestion.questionSlugId &&
        currentQuestion.currentSemanticVersion ===
          previousQuestion.currentSemanticVersion &&
        !areSurveyAnswersEqual({
          left: previousQuestion.currentAnswer,
          right: buildDraft(previousQuestion),
        }) &&
        hasDraftChanged.value
      ) {
        refreshWriteIns({
          previous: previousQuestion,
          current: currentQuestion,
        });
        hydratedQuestion.value = currentQuestion;
        return;
      }

      clearDraft();
      reviewedVersion.value = current.reviewVersion;
      hydratedQuestion.value = currentQuestion;
      const savedAnswer = currentQuestion.currentAnswer;
      if (savedAnswer !== undefined) {
        optionTextValues.value = { ...savedAnswer.optionTextValues };
        selectedSingleOptionSlugId.value = isSingleSelectionChoiceQuestion({
          question: currentQuestion,
        })
          ? (savedAnswer.optionSlugIds[0] ?? null)
          : null;
        selectedMultiOptionSlugIds.value = [...savedAnswer.optionSlugIds];
      }
    },
    { immediate: true }
  );

  return {
    selectedSingleOptionSlugId,
    selectedMultiOptionSlugIds,
    optionTextValues,
    draftAnswer,
    hasDraftChanged,
    isDraftReady,
    needsReview,
    acknowledgeReview,
  };
}
