import { expect, it, vi } from "vitest";

import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
import { createParticipantSurveys } from "./participant-surveys.svelte.js";

it("requires distinct choices from the current question before unlocking participation", () => {
  const first = { id: crypto.randomUUID(), label: "Walking" };
  const second = { id: crypto.randomUUID(), label: "Cycling" };
  const question: ProjectSurveyQuestion = {
    id: crypto.randomUUID(),
    prompt: "Choose two activities",
    options: [first, second],
    required: true,
    isPublicAggregateSuppressionEnabled: true,
    multiple: true,
    minSelections: 2,
    maxSelections: 2,
  };
  const surveys = createParticipantSurveys();
  const onAnswerSaved = vi.fn();
  const flow = surveys({
    onAnswerSaved,
    project: { projectSlug: "neighbourhood" },
    conversation: {
      id: crypto.randomUUID(),
      settings: { activitySurvey: { questions: [question] } },
    },
  });
  const token = flow.beginVisit();
  const response = flow.current;
  if (!response) throw new Error("Missing required survey");
  expect(flow.next()).toBe("question");
  expect(flow.required).toBe(true);
  for (const selection of [
    [first.id, first.id],
    [first.id, crypto.randomUUID()],
  ]) {
    response.select(selection);
    expect(flow.next()).toBe("question");
    expect(flow.current).toBeDefined();
  }
  response.select([first.id, second.id]);
  expect(flow.next()).toBe("complete");
  flow.forgetVisit(token);
  expect(flow.current).toBeUndefined();
  expect(flow.next()).toBe("close");
  expect(onAnswerSaved.mock.calls).toEqual([["activity"]]);
});

it("shares only project answers, preserves prior choices on edit, and withdraws each scope independently", () => {
  const option = { id: crypto.randomUUID(), label: "Walking" };
  const other = { id: crypto.randomUUID(), label: "Cycling" };
  const question: ProjectSurveyQuestion = {
    id: crypto.randomUUID(),
    prompt: "How do you travel?",
    options: [option, other],
    required: false,
    multiple: false,
    isPublicAggregateSuppressionEnabled: true,
    minSelections: 1,
  };
  // A copied question can have the same ID in both scopes.
  const survey = { questions: [question] };
  const project = { projectSlug: "neighbourhood", survey };
  const surveys = createParticipantSurveys();
  const onAnswerSaved = vi.fn();
  const first = surveys({
    onAnswerSaved,
    project,
    conversation: { id: "a", settings: { activitySurvey: survey } },
  });
  const second = surveys({
    project,
    conversation: { id: "b", settings: { activitySurvey: survey } },
  });
  first.beginVisit();
  expect(first.current?.total).toBe(2);
  expect(first.back()).toBe("close");
  expect(first.hasSavedAnswers).toBe(false);
  expect(first.beginWithdrawal("activity")).toBeUndefined();
  expect(first.current?.scope).toBe("project");
  first.current?.select([option.id]);
  expect(onAnswerSaved).not.toHaveBeenCalled();
  expect(first.next()).toBe("question");
  expect(onAnswerSaved.mock.calls).toEqual([["project"]]);
  expect(first.current?.scope).toBe("activity");
  expect(first.current?.selected).toEqual([]);
  expect(first.back()).toBe("question");
  expect(first.current?.selected).toEqual([option.id]);
  first.next();
  expect(first.next()).toBe("complete");
  first.forgetVisit(first.visit);
  expect(first.required).toBe(false);
  second.beginVisit();
  expect(second.current?.total).toBe(1);
  expect(second.current?.scope).toBe("activity");
  second.current?.select([other.id]);
  const saved = {
    scope: "activity" as const,
    originId: "b",
    questionId: question.id,
    version: 1,
  };
  expect(first.savedChoice(saved)).toBeUndefined(); // Uncommitted draft.
  second.next();
  expect(first.savedChoice(saved)).toEqual([other.id]);
  expect(second.savedChoice({ ...saved, originId: "a" })).toEqual([]); // Explicit skip.
  expect(second.savedChoice({ ...saved, version: 2 })).toBeUndefined();
  const otherViewer = createParticipantSurveys()({
    project,
    conversation: { id: "b", settings: { activitySurvey: survey } },
  });
  expect(otherViewer.savedChoice(saved)).toBeUndefined();
  second.beginSummary();
  second.beginQuestion({ scope: "project", questionId: question.id });
  expect(second.current?.selected).toEqual([option.id]);
  second.current?.select([other.id]);
  second.next();
  first.beginSummary();
  first.beginQuestion({ scope: "project", questionId: question.id });
  expect(first.current?.selected).toEqual([other.id]);
  // Editing a response does not authorize withdrawing it.
  first.withdrawReviewedResponse();
  expect(first.required).toBe(false);
  first.beginWithdrawal("activity");
  expect(first.next()).toBe("close");
  expect(first.current).toBeUndefined();
  first.withdrawReviewedResponse();
  expect(first.required).toBe(true);
  expect(second.required).toBe(false);
  second.beginSummary();
  second.beginWithdrawal("project");
  second.withdrawReviewedResponse();
  expect(first.hasSavedAnswers).toBe(false);
  expect(second.hasSavedAnswers).toBe(true);
  second.beginVisit();
  expect(second.current?.scope).toBe("project");
  expect(second.current?.selected).toEqual([]);
});

const travelQuestion = {
  id: "travel",
  prompt: "How do you travel?",
  options: [
    { id: "walk", label: "Walking" },
    { id: "cycle", label: "Cycling" },
  ],
  required: false,
  multiple: false,
  minSelections: 1,
  isPublicAggregateSuppressionEnabled: true,
} satisfies ProjectSurveyQuestion;

it("restores geographic drafts and keeps saved place labels separate from edits", () => {
  const surveys = createParticipantSurveys();
  function preview(prompt: string) {
    return surveys({
      project: {
        projectSlug: "neighbourhood",
        survey: {
          questions: [
            {
              ...travelQuestion,
              prompt,
              required: true,
              options: [],
              geography: {
                edition: "a".repeat(64),
                coverage: ["FR"],
                level: "municipality",
                resolved: [{ code: "FR", level: "municipality" }],
                outside: true,
                outsideLabel: "Outside France",
              },
            },
          ],
        },
      },
      conversation: { id: "local" },
    });
  }
  const first = preview("Where do you live?");
  first.beginVisit();
  first.current?.selectGeography({ value: "geo:INSEE:75056", label: "Paris" });
  const resumed = preview("Home municipality");
  resumed.beginVisit();
  expect(resumed.current?.selected).toEqual(["geo:INSEE:75056"]);
  expect(resumed.current?.geographicLabel).toBe("Paris");
  expect(resumed.next()).toBe("complete");

  const reviewed = preview("Municipality");
  reviewed.beginSummary();
  reviewed.beginQuestion({ scope: "project", questionId: travelQuestion.id });
  reviewed.current?.selectGeography({
    value: "geo:!",
    label: "Outside France",
  });
  const saved = () => reviewed.sections[0].questions[0].selectedOptions;
  expect(saved()).toEqual([{ id: "geo:INSEE:75056", label: "Paris" }]);
  expect(reviewed.next()).toBe("complete");
  expect(saved()).toEqual([{ id: "geo:!", label: "Outside France" }]);
});

it("keeps per-choice text private to the draft and removes it on deselection or disabling", () => {
  const surveys = createParticipantSurveys();
  const forOptions = (options: ProjectSurveyQuestion["options"]) =>
    surveys({
      project: { projectSlug: "neighbourhood" },
      conversation: {
        id: "a",
        settings: {
          activitySurvey: {
            questions: [{ ...travelQuestion, multiple: true, options }],
          },
        },
      },
    });
  const options = travelQuestion.options.map((option) => ({
    ...option,
    allowsText: true,
  }));
  const flow = forOptions(options);
  flow.beginVisit();
  const response = flow.current;
  if (!response) throw new Error("Missing survey");
  response.select(["removed"]);
  expect(flow.next()).toBe("question");
  expect(flow.hasSavedAnswers).toBe(false);
  response.select(["walk", "cycle"]);
  response.setOptionText({ id: "walk", value: "short trips" });
  response.setOptionText({ id: "cycle", value: "  commute  " });
  response.select(["cycle"]);
  response.select(["walk", "cycle"]);
  expect(response.optionTextValues).toEqual({ cycle: "  commute  " });
  expect(flow.next()).toBe("complete");
  flow.beginSummary();
  const travel = { scope: "activity", questionId: "travel" } as const;
  flow.beginQuestion(travel);
  expect(flow.current.optionTextValues).toEqual({ cycle: "commute" });
  flow.current.setOptionText({ id: "cycle", value: "weekends" });
  expect(flow.sections[0].questions[0].selectedOptions?.[1].text).toBe(
    "commute",
  );
  expect(flow.next()).toBe("complete");
  expect(flow.sections[0].questions[0].selectedOptions?.[1].text).toBe(
    "weekends",
  );
  const revised = forOptions(travelQuestion.options);
  expect(revised.required).toBe(false);
  expect(
    revised.sections[0].questions[0].selectedOptions?.[1].text,
  ).toBeUndefined();
  const restored = forOptions(options);
  restored.beginSummary();
  restored.beginQuestion(travel);
  expect(restored.current?.optionTextValues).toEqual({});
});

it("keeps an edit private until saved and changes only the chosen question", () => {
  const project = {
    projectSlug: "neighbourhood",
    survey: {
      questions: [
        travelQuestion,
        {
          ...travelQuestion,
          id: "weekend",
          prompt: "How do you travel at weekends?",
        },
      ],
    },
  };
  const surveys = createParticipantSurveys();
  const first = surveys({ project, conversation: { id: "a" } });
  const second = surveys({ project, conversation: { id: "b" } });
  const travel = { scope: "project", questionId: "travel" } as const;
  first.beginVisit();
  first.current?.select(["walk"]);
  first.forgetVisit(first.visit);
  expect(first.sections[0]?.questions[0]?.selectedOptions).toBeUndefined();
  first.beginSummary();
  first.beginQuestion(travel);
  expect(first.current?.selected).toEqual(["walk"]);
  expect(first.next()).toBe("complete");
  expect(first.required).toBe(true);
  first.beginQuestion(travel);
  first.current?.select(["cycle"]);
  expect(first.sections[0]?.questions[0]?.selectedOptions).toEqual([
    travelQuestion.options[0],
  ]);
  first.forgetVisit(first.visit);
  second.beginSummary();
  second.beginQuestion(travel);
  expect(second.current?.selected).toEqual(["walk"]);
  second.current?.select(["cycle"]);
  expect(second.next()).toBe("complete");
  first.beginSummary();
  first.beginQuestion(travel);
  expect(first.current?.selected).toEqual(["cycle"]);
  expect(first.sections[0]?.questions[1]?.selectedOptions).toBeUndefined();
});

it("reopens stale answers after survey edits without repeating valid answers or reviving the old visit", () => {
  const second = { ...travelQuestion, id: "weekend" };
  const changed = { ...travelQuestion, semanticVersion: 2, required: true };
  const surveys = createParticipantSurveys();
  const forQuestions = (questions: ProjectSurveyQuestion[]) =>
    surveys({
      project: { projectSlug: "neighbourhood", survey: { questions } },
      conversation: { id: "a" },
    });
  const flow = forQuestions([travelQuestion, second]);
  flow.beginVisit();
  flow.current?.select(["walk"]);
  flow.next();
  flow.next();
  flow.beginSummary();
  flow.beginQuestion({ scope: "project", questionId: travelQuestion.id });
  const old = flow.current;
  const revised = forQuestions([changed, second]);
  expect(revised.visit).toBeUndefined();
  revised.beginVisit();
  old?.select(["cycle"]);
  expect(revised.current?.selected).toEqual([]);
  expect(revised.current?.total).toBe(1);
  revised.current?.select(["walk"]);
  expect(revised.next()).toBe("complete");
  expect(revised.required).toBe(false);
  const nowRequired = forQuestions([changed, { ...second, required: true }]);
  nowRequired.beginVisit();
  expect(nowRequired.current?.page).toBe(1);
  expect(nowRequired.next()).toBe("question");
});

it("continues outstanding questions in a report visit and abandons unconfirmed changes on return to its summary", () => {
  const flow = createParticipantSurveys()({
    project: {
      projectSlug: "neighbourhood",
      survey: { questions: [travelQuestion] },
    },
    conversation: {
      id: "a",
      settings: { activitySurvey: { questions: [travelQuestion] } },
    },
  });
  flow.beginVisit();
  flow.current?.select(["walk"]);
  flow.next();
  const summary = flow.beginSummary();
  expect(summary).toBeDefined();
  expect(flow.current).toBeUndefined();
  flow.continueSurvey();
  expect(flow.current?.scope).toBe("activity");
  expect(flow.summaryVisit).toBe(summary);
  flow.returnToSummary();
  expect(flow.current).toBeUndefined();
  expect(flow.continueSurvey()).not.toBe(summary);
  flow.current?.select(["cycle"]);
  expect(flow.next()).toBe("complete");
  flow.returnToSummary();
  expect(flow.visit).toBe(summary);
  expect(flow.continueSurvey()).toBeUndefined();
  flow.beginWithdrawal("project");
  flow.returnToSummary();
  flow.withdrawReviewedResponse();
  expect(flow.required).toBe(false);
  flow.beginWithdrawal("activity");
  flow.withdrawReviewedResponse();
  expect(flow.hasSavedAnswers).toBe(true);
  expect(flow.visit).toBe(summary);
  expect(flow.withdrawalScope).toBeUndefined();
  expect(flow.continueSurvey()).toBeDefined();
  expect(flow.current?.scope).toBe("activity");
  expect(flow.current?.selected).toEqual([]);
});

it("retires the visit when a previously absent survey is added, even if it is later removed", () => {
  const surveys = createParticipantSurveys();
  const conversation = { id: "a" };
  const project = {
    projectSlug: "neighbourhood",
    survey: { questions: [travelQuestion] },
  };
  const initial = surveys({ project, conversation });
  initial.beginSummary();
  const combined = surveys({
    project,
    conversation: {
      ...conversation,
      settings: { activitySurvey: project.survey },
    },
  });
  expect(combined.visit).toBeUndefined();
  expect(initial.beginVisit()).toBeUndefined();
  expect(surveys({ project, conversation }).visit).toBeUndefined();
});

it("keeps a partial draft on reorder but never restores an option that cannot be deselected", () => {
  const surveys = createParticipantSurveys();
  const question = {
    ...travelQuestion,
    multiple: true,
    minSelections: 2,
    required: true,
  } satisfies ProjectSurveyQuestion;
  const forOptions = (options: ProjectSurveyQuestion["options"]) =>
    surveys({
      project: {
        projectSlug: "neighbourhood",
        survey: { questions: [{ ...question, options }] },
      },
      conversation: { id: "a" },
    });
  const original = forOptions(question.options);
  original.beginVisit();
  original.current?.select(["walk"]);
  const reordered = forOptions([...question.options].reverse());
  reordered.beginVisit();
  expect(reordered.current?.selected).toEqual(["walk"]);
  const replaced = forOptions([
    { id: "bus", label: "Bus" },
    { id: "cycle", label: "Cycling" },
  ]);
  replaced.beginVisit();
  expect(replaced.current?.selected).toEqual([]);
});
