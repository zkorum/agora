import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import { isProjectSurveyAnswerComplete } from "$logic/agora/project-survey.js";

import {
  type ProjectSurvey,
  type ProjectSurveyQuestion,
  sameSurvey,
} from "../../../../../shared/src/projectSurvey.js";

export type ParticipantSurveyScope = "project" | "activity";

function createResponse({
  scope,
  survey,
}: {
  scope: ParticipantSurveyScope;
  survey: ProjectSurvey;
}) {
  // An absent answer is outstanding. An empty array is an explicit skip.
  const answers = new SvelteMap<string, string[]>();
  const drafts = new SvelteMap<string, string[]>();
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
  | { kind: "question"; step: Step; draft: { selected: string[] } }
  | { kind: "withdraw"; stage: Stage };

function selectedOptions({ stage, question }: Step) {
  return stage.drafts.get(question.id) ?? stage.answers.get(question.id) ?? [];
}

function matchingOptions({
  options,
  selected,
}: {
  options: ProjectSurveyQuestion["options"];
  selected: string[];
}) {
  if (!selected.length) return [];
  const ids = new Set(selected);
  return options.filter(({ id }) => ids.has(id));
}

function retainsDraft({
  question,
  draft,
}: {
  question: ProjectSurveyQuestion;
  draft: string[];
}) {
  // A partial draft can be below the minimum, but every selected option
  // must still exist and be removable in the current question.
  const maximum = question.multiple
    ? (question.maxSelections ?? question.options.length)
    : 1;
  if (draft.length > maximum) return false;
  return (
    matchingOptions({ options: question.options, selected: draft }).length ===
    draft.length
  );
}

/** Private to one workspace/account. Neither drafts nor submitted options
 * enter browser storage, the URL, the shared preview or the API. */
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
          if (
            isProjectSurveyAnswerComplete({
              question,
              selectedOptionIds: answer,
            })
          )
            entry.answers.set(question.id, answer);
          // A visit may have gone Back and experimented with another choice.
          // Do not turn that abandoned edit into the new outstanding answer.
          continue;
        }
        // A cosmetic edit or reorder does not invalidate a partial selection.
        const draft = previous.drafts.get(question.id);
        if (draft && retainsDraft({ question, draft }))
          entry.drafts.set(question.id, draft);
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
    const projectSurvey = project.survey;
    const activitySurvey = conversation.settings?.activitySurvey;
    const [projectStage, activityStage] = untrack(() => [
      stageFor({
        scope: "project",
        key: projectKey,
        survey: projectSurvey,
      }),
      stageFor({ scope: "activity", key: activityKey, survey: activitySurvey }),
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
        get selected() {
          return active.kind === "question"
            ? active.draft.selected
            : selectedOptions(step);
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
        return question && answer ? [...answer] : undefined;
      },
      get required() {
        return stages.some(unfinished);
      },
      get hasSavedAnswers() {
        return stages.some((stage) => stage.answers.size > 0);
      },
      get sections() {
        return stages.map(({ scope, survey, answers }) => ({
          scope,
          questions: survey.questions.map(
            ({ id, prompt, required, options }) => {
              const selected = answers.get(id);
              return {
                id,
                prompt,
                required,
                // Never expose unfinished drafts in the saved response summary.
                selectedOptions:
                  selected && matchingOptions({ options, selected }),
              };
            },
          ),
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
          selected: [
            ...(stage.answers.get(question.id) ?? selectedOptions(step)),
          ],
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
            return [...step.selected];
          },
          select(selection: string[]) {
            if (activeVisit() !== active) return;
            if (active.kind === "question")
              active.draft.selected = [...selection];
            else stage.drafts.set(question.id, [...selection]);
          },
        };
      },
      next(): "complete" | "question" | "close" {
        const step = activeStep();
        if (!step) return "close";
        const { active, stage, question, selected } = step;
        if (
          !isProjectSurveyAnswerComplete({
            question,
            selectedOptionIds: selected,
          })
        )
          return "question";
        stage.answers.set(question.id, [...selected]);
        stage.drafts.delete(question.id);
        onAnswerSaved?.(stage.scope);
        if (
          active.kind === "question" ||
          active.position + 1 === active.steps.length
        )
          return "complete";
        visit = { ...active, position: active.position + 1 };
        return "question";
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
