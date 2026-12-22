import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import {
  type ParticipantSurveyAnswer,
  savedSurveyAnswer,
  surveyAnswerDraft,
  surveyAnswerIssue,
  surveyOptionText,
} from "$logic/agora/participant-survey-answer.js";
import { isProjectSurveyAnswerComplete } from "$logic/agora/project-survey.js";

import {
  type ProjectSurvey,
  type ProjectSurveyQuestion,
  sameSurvey,
} from "../../../../../shared/src/projectSurvey.js";
import { outsideGeographicId } from "../../../../../shared/src/surveyGeography.js";
import { surveyAnswerEditor } from "./survey-answer-editor.js";

export type ParticipantSurveyScope = "project" | "activity";

function createResponse({
  scope,
  survey,
}: {
  scope: ParticipantSurveyScope;
  survey: ProjectSurvey;
}) {
  // An absent answer is outstanding. An empty selection is an explicit skip.
  const answers = new SvelteMap<string, ParticipantSurveyAnswer>();
  const drafts = new SvelteMap<string, ParticipantSurveyAnswer>();
  return { scope, survey, answers, drafts };
}

type Stage = ReturnType<typeof createResponse>;
interface Step {
  stage: Stage;
  question: ProjectSurveyQuestion;
}

type SurveyVisit =
  | { kind: "summary" }
  | { kind: "without-questions" }
  | {
      kind: "onboarding";
      steps: Step[];
      position: number;
    }
  | { kind: "question"; step: Step; draft: { answer: ParticipantSurveyAnswer } }
  | { kind: "withdraw"; stage: Stage };

function emptyAnswer(): ParticipantSurveyAnswer {
  return { selected: [], optionTextValues: {} };
}

function currentAnswer({ stage, question }: Step): ParticipantSurveyAnswer {
  return (
    stage.drafts.get(question.id) ??
    stage.answers.get(question.id) ??
    emptyAnswer()
  );
}

function matchingOptions({
  question,
  answer,
}: {
  question: ProjectSurveyQuestion;
  answer: ParticipantSurveyAnswer;
}) {
  const { geography, options } = question;
  const [id] = answer.selected;
  if (!id) return [];
  if (geography?.resolved) {
    const label =
      id === outsideGeographicId
        ? geography.outsideLabel
        : answer.geographicLabel;
    return label ? [{ id, label }] : [];
  }
  const ids = new Set(answer.selected);
  return options.filter((option) => ids.has(option.id));
}

function retainsDraft({
  question,
  draft,
}: {
  question: ProjectSurveyQuestion;
  draft: readonly string[];
}) {
  if (question.geography?.resolved)
    return (
      !draft.length ||
      isProjectSurveyAnswerComplete({ question, selectedOptionIds: draft })
    );
  const maximum = question.multiple
    ? (question.maxSelections ?? question.options.length)
    : 1;
  if (draft.length > maximum) return false;
  const selected = new Set(draft);
  return (
    question.options.filter(({ id }) => selected.has(id)).length ===
    draft.length
  );
}

/** Practice survey answers and drafts live only in this Preview. */
export function createParticipantSurveys() {
  const entries = new SvelteMap<string, Stage>();
  let visit = $state.raw<
    SurveyVisit & {
      projectKey: string;
      activityKey: string;
      token: string;
      summaryToken?: string;
    }
  >();

  function stageFor({
    scope,
    key,
    survey,
  }: {
    scope: ParticipantSurveyScope;
    key: string;
    survey: ProjectSurvey | undefined;
  }) {
    const previous = entries.get(key);
    if (!previous && !survey) return undefined;
    if (previous && sameSurvey({ previous: previous.survey, survey }))
      return previous;
    // Adding the first survey in a scope also changes the itinerary, even
    // when the participant was only reviewing the other scope.
    if (visit?.projectKey === key || visit?.activityKey === key)
      visit = undefined;
    if (!survey) {
      entries.delete(key);
      return undefined;
    }
    const entry = createResponse({ scope, survey });
    if (previous) {
      const versions: Partial<Record<string, number>> = Object.fromEntries(
        previous.survey.questions.map((q) => [q.id, q.semanticVersion ?? 1]),
      );
      for (const question of survey.questions) {
        if (versions[question.id] !== (question.semanticVersion ?? 1)) continue;
        const answer = previous.answers.get(question.id);
        if (answer !== undefined) {
          if (!surveyAnswerIssue({ question, answer }))
            entry.answers.set(
              question.id,
              surveyAnswerDraft({ question, ...answer }),
            );
          continue;
        }
        const draft = previous.drafts.get(question.id);
        if (draft && retainsDraft({ question, draft: draft.selected }))
          entry.drafts.set(
            question.id,
            surveyAnswerDraft({ question, ...draft }),
          );
      }
    }
    entries.set(key, entry);
    return entry;
  }

  return function flowFor({
    project,
    conversation,
    onAnswerSaved,
  }: {
    project: { projectSlug: string; survey?: ProjectSurvey };
    conversation: { id: string; settings?: { activitySurvey?: ProjectSurvey } };
    onAnswerSaved?: (scope: ParticipantSurveyScope) => void;
  }) {
    const projectKey = `project:${project.projectSlug}`;
    const activityKey = `activity:${project.projectSlug}/${conversation.id}`;
    // Staged edits can mutate a question in place. Keep the old definition
    // intact so disabling write-ins also retires their saved and draft text.
    const definitions = {
      project: $state.snapshot(project.survey),
      activity: $state.snapshot(conversation.settings?.activitySurvey),
    };
    const [projectStage, activityStage] = untrack(() => [
      stageFor({
        scope: "project",
        key: projectKey,
        survey: definitions.project,
      }),
      stageFor({
        scope: "activity",
        key: activityKey,
        survey: definitions.activity,
      }),
    ]);
    const stages = [projectStage, activityStage].filter(
      (stage) => stage !== undefined,
    );
    const unanswered = ({ stage, question }: Step) =>
      !stage.answers.has(question.id);
    const unfinished = (stage: Stage) =>
      stage.answers.size < stage.survey.questions.length;
    // A history entry may outlive its activity component. Reopen it only
    // against the same questions; an edit can change the meaning of its page.
    const currentSurveys = () =>
      entries.get(projectKey) === projectStage &&
      entries.get(activityKey) === activityStage;
    const activeVisit = () =>
      visit?.activityKey === activityKey && currentSurveys()
        ? visit
        : undefined;
    function startVisit({
      content,
      token = crypto.randomUUID(),
      summaryToken,
    }: {
      content: SurveyVisit;
      token?: string;
      summaryToken?: string;
    }) {
      if (!currentSurveys()) return undefined;
      visit = { ...content, projectKey, activityKey, token, summaryToken };
      return token;
    }
    function remainingQuestions(): SurveyVisit | undefined {
      if (!currentSurveys()) return undefined;
      const candidates = stages
        .filter(unfinished)
        .flatMap((stage) =>
          stage.survey.questions.map((question) => ({ stage, question })),
        );
      const position = candidates.findIndex(unanswered);
      if (position < 0) return undefined;
      // Keep Back available on resume, but don't ask for still-valid answers
      // after a revised or inserted question. The last outstanding page finishes.
      const itinerary = candidates.filter(
        (step, index) => index < position || unanswered(step),
      );
      // Reopening a submitted answer shows the last committed choice, not
      // an abandoned edit. Preserve drafts for still-outstanding questions.
      for (const { stage, question } of itinerary)
        if (stage.answers.has(question.id)) stage.drafts.delete(question.id);
      return {
        kind: "onboarding",
        steps: itinerary,
        position,
      };
    }
    function activeStep() {
      const active = activeVisit();
      if (active?.kind !== "question" && active?.kind !== "onboarding")
        return undefined;
      const step =
        active.kind === "question"
          ? active.step
          : active.steps[active.position];
      return {
        active,
        ...step,
        get answer() {
          return active.kind === "question"
            ? active.draft.answer
            : currentAnswer(step);
        },
      };
    }
    function returnToSummary() {
      const active = activeVisit();
      if (!active?.summaryToken) return;
      // Retire the action (including its private edit draft) without closing
      // the drawer while the browser returns to its summary history entry.
      startVisit({
        content: { kind: "summary" },
        token: active.summaryToken,
        summaryToken: active.summaryToken,
      });
    }
    return {
      // Read only committed choices in this owner's store. Looking up another
      // activity must not start a survey, reconcile drafts or mark a visit.
      savedChoice({
        scope,
        originId,
        questionId,
        version,
      }: {
        scope: ParticipantSurveyScope;
        originId: string;
        questionId: string;
        version: number;
      }) {
        const stage = entries.get(
          scope === "project"
            ? projectKey
            : `activity:${project.projectSlug}/${originId}`,
        );
        const question = stage?.survey.questions.find(
          (q) => q.id === questionId && (q.semanticVersion ?? 1) === version,
        );
        const answer = stage?.answers.get(questionId);
        return question && answer ? [...answer.selected] : undefined;
      },
      get required() {
        return stages.some(unfinished);
      },
      get hasSavedAnswers() {
        return stages.some((stage) => stage.answers.size > 0);
      },
      get sections() {
        if (!currentSurveys()) return [];
        return stages.map(({ scope, survey, answers }) => ({
          scope,
          questions: survey.questions.map((question) => {
            const { id, prompt, required } = question;
            const answer = answers.get(id);
            return {
              id,
              prompt,
              required,
              selectedOptions:
                answer &&
                matchingOptions({ question, answer }).map(({ id, label }) => ({
                  id,
                  label,
                  text: surveyOptionText({
                    id,
                    values: answer.optionTextValues,
                  }),
                })),
            };
          }),
        }));
      },
      get visit() {
        return activeVisit()?.token;
      },
      get summaryVisit() {
        return activeVisit()?.summaryToken;
      },
      get editingQuestion() {
        return activeVisit()?.kind === "question";
      },
      get withoutQuestions() {
        return activeVisit()?.kind === "without-questions";
      },
      get withdrawalScope() {
        const active = activeVisit();
        return active?.kind === "withdraw" ? active.stage.scope : undefined;
      },
      beginVisit() {
        const content = remainingQuestions();
        return content && startVisit({ content });
      },
      beginWithoutQuestions() {
        return startVisit({ content: { kind: "without-questions" } });
      },
      beginSummary() {
        if (!stages.length) return undefined;
        const token = crypto.randomUUID();
        return startVisit({
          content: { kind: "summary" },
          token,
          summaryToken: token,
        });
      },
      continueSurvey() {
        const summaryToken = activeVisit()?.summaryToken;
        if (!summaryToken) return undefined;
        const content = remainingQuestions();
        return content ? startVisit({ content, summaryToken }) : undefined;
      },
      returnToSummary,
      beginQuestion({
        scope,
        questionId,
      }: {
        scope: ParticipantSurveyScope;
        questionId: string;
      }) {
        const summaryToken = activeVisit()?.summaryToken;
        if (!summaryToken) return undefined;
        const stage = stages.find((stage) => stage.scope === scope);
        const question = stage?.survey.questions.find(
          (item) => item.id === questionId,
        );
        if (!stage || !question) return undefined;
        const step = { stage, question };
        // A management edit is isolated until Save, including when a draft
        // already exists for an outstanding onboarding question.
        const draft = $state({
          answer: stage.answers.get(question.id) ?? currentAnswer(step),
        });
        return startVisit({
          content: { kind: "question", step, draft },
          summaryToken,
        });
      },
      beginWithdrawal(scope: ParticipantSurveyScope) {
        const summaryToken = activeVisit()?.summaryToken;
        if (!summaryToken) return undefined;
        const stage = stages.find((stage) => stage.scope === scope);
        return stage?.answers.size
          ? startVisit({
              content: { kind: "withdraw", stage },
              summaryToken,
            })
          : undefined;
      },
      forgetVisit(token: string | undefined) {
        if (token && activeVisit()?.token === token) visit = undefined;
      },
      withdrawReviewedResponse() {
        const active = activeVisit();
        if (active?.kind !== "withdraw") return;
        active.stage.answers.clear();
        active.stage.drafts.clear();
        returnToSummary();
      },
      get current() {
        const step = activeStep();
        if (!step) return undefined;
        const { active, stage, question } = step;
        const editor = surveyAnswerEditor({
          question,
          read: () => (activeVisit() === active ? step.answer : emptyAnswer()),
          write(answer) {
            if (activeVisit() !== active) return;
            if (active.kind === "question") active.draft.answer = answer;
            else stage.drafts.set(question.id, answer);
          },
        });
        return {
          scope: stage.scope,
          // A resumed itinerary may start at activity page zero after project completion.
          isFirstQuestion:
            stage === stages[0] && question === stage.survey.questions[0],
          // The view renders only the resolved step. It must not infer the
          // next question from a downloaded form or its array order.
          question,
          total: active.kind === "question" ? 1 : active.steps.length,
          page: active.kind === "question" ? 0 : active.position,
          pageOffset:
            active.kind === "question"
              ? stage.survey.questions.indexOf(question)
              : 0,
          get selected() {
            return [...editor.selected];
          },
          get geographicLabel() {
            return editor.geographicLabel;
          },
          selectGeography: editor.selectGeography,
          get optionTextValues() {
            return { ...editor.optionTextValues };
          },
          select: editor.select,
          setOptionText: editor.setOptionText,
        };
      },
      next(): "complete" | "question" | "close" {
        const step = activeStep();
        if (!step) return "close";
        const { active, stage, question, answer } = step;
        if (surveyAnswerIssue({ question, answer })) return "question";
        stage.answers.set(question.id, savedSurveyAnswer(answer));
        stage.drafts.delete(question.id);
        const complete =
          active.kind === "question" ||
          active.position + 1 === active.steps.length;
        if (!complete) visit = { ...active, position: active.position + 1 };
        onAnswerSaved?.(stage.scope);
        return complete ? "complete" : "question";
      },
      back(): "question" | "close" {
        const active = activeVisit();
        if (active?.kind !== "onboarding" || active.position <= 0)
          return "close";
        visit = { ...active, position: active.position - 1 };
        return "question";
      },
    };
  };
}

export type ParticipantSurveyFlow = ReturnType<
  ReturnType<typeof createParticipantSurveys>
>;
