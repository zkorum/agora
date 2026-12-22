import type { SurveyQuestionFormItem } from "src/shared/types/zod";
import { afterEach, describe, expect, it } from "vitest";
import { effectScope, nextTick, ref } from "vue";

import { useSurveyAnswerDraft } from "./useSurveyAnswerDraft";

function createQuestion(): Extract<
  SurveyQuestionFormItem,
  { questionType: "choice" }
> {
  return {
    questionSlugId: "question1",
    questionType: "choice",
    questionText: "How do you travel?",
    displayOrder: 0,
    isRequired: true,
    isPublicAggregateSuppressionEnabled: false,
    choiceDisplay: "list",
    constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
    options: [
      { optionSlugId: "bicycle", optionText: "Bicycle", displayOrder: 0 },
      {
        optionSlugId: "other",
        optionText: "Other",
        allowsText: true,
        displayOrder: 1,
      },
    ],
    currentAnswer: {
      questionType: "choice",
      optionSlugIds: ["other"],
      optionTextValues: { other: "Train" },
    },
    isPassed: false,
    isStale: false,
    isMissingRequired: false,
    isCurrentAnswerValid: true,
    currentSemanticVersion: 1,
  };
}
const scopes: ReturnType<typeof effectScope>[] = [];
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
});
function createDraft() {
  const scope = effectScope();
  scopes.push(scope);
  const question = ref(createQuestion());
  const loading = ref(false);
  const viewerUserId = ref("viewer1");
  const reviewVersion = ref("original");
  const draft = scope.run(() =>
    useSurveyAnswerDraft({
      question: () => (loading.value ? undefined : question.value),
      viewerUserId,
      reviewVersion: () => (loading.value ? undefined : reviewVersion.value),
    })
  );
  if (draft === undefined) throw new Error("Expected active test scope");
  return { question, draft, viewerUserId, loading, reviewVersion };
}

describe("survey draft hydration", () => {
  it("keeps an unsaved write-in through refresh and explicitly clears saved text", async () => {
    const { question, draft, loading } = createDraft();
    expect(draft.optionTextValues.value.other).toBe("Train");
    expect(draft.hasDraftChanged.value).toBe(false);
    draft.optionTextValues.value.other = "  Bus  ";
    expect(draft.hasDraftChanged.value).toBe(true);
    loading.value = true;
    await nextTick();
    expect(draft.isDraftReady.value).toBe(false);
    expect(draft.draftAnswer.value).toBeUndefined();
    loading.value = false;
    await nextTick();
    expect(draft.draftAnswer.value?.optionTextValues).toEqual({ other: "Bus" });
    expect(question.value.currentAnswer?.optionTextValues).toEqual({
      other: "Train",
    });
    draft.optionTextValues.value.other = " ";
    expect(draft.hasDraftChanged.value).toBe(true);
    expect(draft.draftAnswer.value).toEqual({
      questionType: "choice",
      optionSlugIds: ["other"],
      optionTextValues: {},
    });
  });

  it("drops unsaved text if the field is disabled during editing", async () => {
    const { question, draft } = createDraft();
    draft.optionTextValues.value.other = "Bus";
    question.value = {
      ...question.value,
      options: question.value.options.map((o) => ({ ...o, allowsText: false })),
      currentAnswer: { questionType: "choice", optionSlugIds: ["other"] },
    };
    await nextTick();
    expect(draft.optionTextValues.value).toEqual({});
    expect(draft.selectedSingleOptionSlugId.value).toBe("other");
    expect(draft.hasDraftChanged.value).toBe(false);
  });

  it("keeps a new selection without resubmitting a write-in cleared during editing", async () => {
    const { question, draft } = createDraft();
    question.value = {
      ...question.value,
      constraints: { type: "choice", minSelections: 1, maxSelections: 2 },
    };
    await nextTick();
    draft.selectedMultiOptionSlugIds.value.push("bicycle");
    question.value = {
      ...question.value,
      currentAnswer: { questionType: "choice", optionSlugIds: ["other"] },
    };
    await nextTick();
    expect(draft.draftAnswer.value).toEqual({
      questionType: "choice",
      optionSlugIds: ["other", "bicycle"],
      optionTextValues: {},
    });
  });

  it("does not carry an unsaved answer into a new semantic question version", async () => {
    const { question, draft } = createDraft();
    draft.selectedSingleOptionSlugId.value = "bicycle";
    question.value = {
      ...question.value,
      currentSemanticVersion: 2,
      currentAnswer: undefined,
      isCurrentAnswerValid: false,
      isMissingRequired: true,
    };
    await nextTick();
    expect(draft.selectedSingleOptionSlugId.value).toBeNull();
    expect(draft.hasDraftChanged.value).toBe(false);
  });

  it("keeps unsaved selections during a background form refresh", async () => {
    const { question, draft } = createDraft();
    draft.selectedSingleOptionSlugId.value = "bicycle";
    question.value = { ...question.value };
    await nextTick();
    expect(draft.selectedSingleOptionSlugId.value).toBe("bicycle");
    expect(draft.hasDraftChanged.value).toBe(true);
    expect(draft.needsReview.value).toBe(false);
  });

  it("requires a new review for every competing edit while preserving the draft", async () => {
    const { question, draft, reviewVersion, loading } = createDraft();
    draft.optionTextValues.value.other = "Bus";
    for (const text of ["Car", "Taxi"]) {
      loading.value = true;
      await nextTick();
      question.value = {
        ...question.value,
        currentAnswer: {
          questionType: "choice",
          optionSlugIds: ["other"],
          optionTextValues: { other: text },
        },
      };
      reviewVersion.value = text;
      loading.value = false;
      await nextTick();
      expect(draft.needsReview.value).toBe(true);
      expect(draft.draftAnswer.value?.optionTextValues).toEqual({
        other: "Bus",
      });
      draft.acknowledgeReview();
      expect(draft.needsReview.value).toBe(false);
    }
  });

  it("hydrates a save echo and resets the changed state", async () => {
    const { question, draft } = createDraft();
    draft.selectedSingleOptionSlugId.value = "bicycle";
    question.value = {
      ...question.value,
      currentAnswer: {
        questionType: "choice",
        optionSlugIds: ["bicycle"],
      },
    };
    await nextTick();
    expect(draft.selectedSingleOptionSlugId.value).toBe("bicycle");
    expect(draft.hasDraftChanged.value).toBe(false);
  });

  it("loads the new question rather than carrying a selection across steps", async () => {
    const { question, draft } = createDraft();
    draft.selectedSingleOptionSlugId.value = "bicycle";
    question.value = {
      ...question.value,
      questionSlugId: "question2",
      currentAnswer: undefined,
    };
    await nextTick();
    expect(draft.selectedSingleOptionSlugId.value).toBeNull();
    expect(draft.isDraftReady.value).toBe(true);
  });

  it("clears private draft selections when the viewer changes and then hydrates the new viewer's response", async () => {
    const { question, draft, viewerUserId } = createDraft();
    draft.selectedSingleOptionSlugId.value = "bicycle";
    viewerUserId.value = "viewer2";
    await nextTick();
    expect(draft.optionTextValues.value).toEqual({});
    expect(draft.selectedSingleOptionSlugId.value).toBeNull();
    expect(draft.isDraftReady.value).toBe(false);
    question.value = {
      ...question.value,
      currentAnswer: {
        questionType: "choice",
        optionSlugIds: ["bicycle"],
      },
    };
    await nextTick();
    expect(draft.selectedSingleOptionSlugId.value).toBe("bicycle");
    expect(draft.hasDraftChanged.value).toBe(false);
    expect(draft.isDraftReady.value).toBe(true);
  });
});
