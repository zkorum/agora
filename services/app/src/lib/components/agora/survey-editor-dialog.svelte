<script lang="ts">
  import { onMount, type Snippet, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { createProjectSurveyExample } from "$logic/agora/project-survey-examples.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import FieldLabel from "$ui/shared/field-label.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import NumberField from "$ui/shared/number-field.svelte";
  import RequiredFieldsNote from "$ui/shared/required-fields-note.svelte";
  import Select from "$ui/shared/select.svelte";

  import {
    finalizeSurveyEdit,
    type ProjectSurvey,
    type ProjectSurveyQuestion,
    projectSurveyQuestionErrors,
    projectSurveySchema,
  } from "../../../../../shared/src/projectSurvey.js";
  import {
    isPostgresText,
    MAX_LENGTH_SURVEY_OPTION,
    MAX_LENGTH_SURVEY_QUESTION,
  } from "../../../../../shared/src/shared.js";
  import type { SurveyGeography } from "../../../../../shared/src/surveyGeography.js";
  import type { ChoiceDisplays } from "./activity-survey-config.js";
  import EditorDialog from "./editor-dialog.svelte";
  import PreviewExitLabel from "./preview-exit-label.svelte";
  import ProjectSurveyNavigation from "./project-survey-navigation.svelte";
  import ProjectSurveyPreview from "./project-survey-preview.svelte";
  import ProjectSurveyPrivacyField from "./project-survey-privacy-field.svelte";
  import ProjectSurveyProgress from "./project-survey-progress.svelte";
  import { pinnedQuestion } from "./ranking-source-navigation.js";
  import SurveyGeographyEditor from "./survey-geography-editor.svelte";
  import SurveyMeaningChangeField from "./survey-meaning-change-field.svelte";
  import SurveyOptionEditor from "./survey-option-editor.svelte";
  import SurveyQuestionEditor from "./survey-question-editor.svelte";

  type SurveyValue = ProjectSurvey | undefined;
  type DraftField =
    ProjectSurveyQuestion | ProjectSurveyQuestion["options"][number];
  type Editor = {
    action: "edit";
    survey: SurveyValue;
    confirmedSurvey: SurveyValue;
  } & (
    | {
        scope: "conversation";
        displays: ChoiceDisplays;
        saveLabel: string;
        apply: (value: SurveyValue, displays: ChoiceDisplays) => void;
      }
    | {
        scope: "project";
        apply: (value: SurveyValue) => void;
        saveOnNavigation: (value: SurveyValue) => Promise<boolean | undefined>;
        discardOnNavigation: () => void;
        saveConfirmation: Snippet;
        saveDescription: string;
        navigationError: () => string | undefined;
      }
  );
  type SurveyControl =
    | Editor
    | { action: "link"; scope: "project"; survey: SurveyValue; href: string }
    | {
        action: "view";
        scope: "conversation";
        survey: SurveyValue;
        displays: ChoiceDisplays;
      };
  let {
    editor,
    dir,
    disabled,
    initialQuestion,
    questionSlugIds,
    lockMessage,
    readFeedback,
  }: {
    editor: SurveyControl;
    lockMessage?: string;
    readFeedback?: Snippet;
    dir: "rtl" | "ltr";
    disabled: boolean;
    initialQuestion?: { questionId: string; version: number };
    questionSlugIds?: Readonly<Record<string, string>>;
  } = $props();
  const { scope, survey } = $derived(editor);
  const actionGroup =
    "flex min-w-0 flex-wrap [&_button]:min-h-11 [&_button]:min-w-0 [&_button]:max-w-full [&_button]:wrap-anywhere [&_button]:whitespace-normal";
  const readOnly = $derived(editor.action !== "edit");
  const saveDisabled = $derived(disabled || readOnly);
  const questionCount = $derived(survey?.questions.length ?? 0);
  const displays = $derived(
    editor.scope === "conversation" ? editor.displays : undefined,
  );
  const focusQuestion = $derived(
    pinnedQuestion({ survey, pin: initialQuestion, questionSlugIds }),
  );

  type LimitInputEvent = Event & { currentTarget: HTMLInputElement };
  type View =
    | { kind: "edit" | "remove" }
    | {
        kind: "preview";
        survey: ProjectSurvey;
        page: number;
        fromEditor: boolean;
      };
  const id = $props.id();
  let opener: HTMLButtonElement | undefined;
  let previewForm = $state.raw<{ canAdvance(): boolean }>();
  let view = $state.raw<View>();
  const confirmation = $derived(view?.kind === "remove");
  let baseline = $state.raw<{
    editor: Editor;
    confirmedSurvey: SurveyValue;
    openingQuestions: string;
  }>();
  const stagedProjectEditor = $derived(
    baseline?.editor.scope === "project" ? baseline.editor : undefined,
  );
  let questions = $state<ProjectSurveyQuestion[]>([]);
  const expandedQuestions = new SvelteSet<string>();
  let choiceDisplays = $state<ChoiceDisplays>({});
  let saveFailed = $state(false);
  // Only controls present at the last attempt should show live validation.
  // Removed questions and options need not stay in the editor's bookkeeping.
  let attemptedFields = $state.raw<WeakSet<DraftField>>();
  const parsedDraft = $derived(projectSurveySchema.safeParse({ questions }));
  const questionErrors = $derived(
    parsedDraft.success
      ? undefined
      : projectSurveyQuestionErrors(parsedDraft.error),
  );

  function surveyTextError({
    field,
    issue,
  }: {
    field: "prompt" | "label";
    issue: string | undefined;
  }) {
    if (!issue) return undefined;
    if (issue === "invalid_text") return m.survey_text_invalid();
    if (issue === "too_big")
      return m.survey_text_too_long({
        limit: formatExactAmount(
          field === "prompt"
            ? MAX_LENGTH_SURVEY_QUESTION
            : MAX_LENGTH_SURVEY_OPTION,
        ),
      });
    if (field === "label" && issue === "custom")
      return m.survey_option_duplicate();
    return field === "prompt"
      ? m.survey_question_text_required()
      : m.survey_option_text_required();
  }

  // valueAsNumber is NaN for unfinished input. Zod rejects that draft value;
  // never write it back to the control, which owns the user's partial text.
  function displayLimit(value: number | undefined) {
    return Number.isNaN(value) ? undefined : value;
  }

  function readMaximum(input: HTMLInputElement) {
    return input.value === "" && !input.validity.badInput
      ? undefined
      : input.valueAsNumber;
  }
  const confirmedQuestions = $derived(
    new Map(
      baseline?.confirmedSurvey?.questions.map((question) => [
        question.id,
        {
          question,
          optionsById: new Map(
            question.options.map((option) => [option.id, option]),
          ),
        },
      ]),
    ),
  );
  const formats = $derived({
    single: { value: "single", label: m.project_survey_single() },
    multiple: { value: "multiple", label: m.project_survey_multiple() },
    geography: { value: "geography", label: m.survey_geography() },
  } as const);
  type Format = keyof typeof formats;
  const formatItems = $derived(Object.values(formats));
  const examples = $derived([
    { kind: "age", label: m.project_survey_age() },
    { kind: "sexAtBirth", label: m.project_survey_sex_at_birth() },
    { kind: "gender", label: m.project_survey_gender() },
  ] as const);

  function newOption() {
    return { id: crypto.randomUUID(), label: "" };
  }

  const alternateFormats = new WeakMap<
    ProjectSurveyQuestion,
    {
      format: ProjectSurveyQuestion;
      display: ChoiceDisplays[string] | undefined;
    }
  >();

  function changeFormat({
    question,
    value,
  }: {
    question: ProjectSurveyQuestion;
    value: Format | undefined;
  }) {
    if (!value || readOnly) return;
    if (!!question.geography !== (value === "geography")) {
      const previous = alternateFormats.get(question);
      alternateFormats.set(question, {
        format: { ...question },
        display: choiceDisplays[question.id],
      });
      delete question.maxSelections;
      question.minSelections = 1;
      if (value === "geography") {
        question.multiple = false;
        question.geography = previous?.format.geography ?? {
          edition: "",
          coverage: [],
          level: "country",
          outside: false,
        };
        question.options = previous?.format.options ?? [];
        if (scope === "conversation") choiceDisplays[question.id] = "dropdown";
        return;
      }
      delete question.geography;
      question.options = previous?.format.options ?? [newOption(), newOption()];
      if (previous?.display) choiceDisplays[question.id] = previous.display;
      else {
        const { [question.id]: _, ...remaining } = choiceDisplays;
        choiceDisplays = remaining;
      }
      if (previous?.format.multiple && value === "multiple") {
        question.multiple = true;
        question.minSelections = previous.format.minSelections;
        question.maxSelections = previous.format.maxSelections;
        return;
      }
    }
    if (question.multiple === (value === "multiple")) return;
    question.multiple = value === "multiple";
    question.minSelections = 1;
    delete question.maxSelections;
  }

  function newQuestion(): ProjectSurveyQuestion {
    return {
      id: crypto.randomUUID(),
      prompt: "",
      multiple: true,
      minSelections: 1,
      required: false,
      isPublicAggregateSuppressionEnabled: true,
      options: [newOption(), newOption()],
    };
  }

  function startPreview(event?: MouseEvent) {
    if (disabled || view || !survey?.questions.length) return;
    if (event?.currentTarget instanceof HTMLButtonElement)
      opener = event.currentTarget;
    view = { kind: "preview", survey, page: 0, fromEditor: false };
  }

  onMount(() => {
    const question = focusQuestion;
    if (!question || disabled || !survey) return;
    if (editor.action === "view")
      view = {
        kind: "preview",
        survey,
        page: survey.questions.indexOf(question),
        fromEditor: false,
      };
    else if (editor.action === "edit") startEdit();
  });
  function questionSignature() {
    return JSON.stringify(
      questions.map((question) => ({
        question,
        display: choiceDisplays[question.id] ?? "auto",
      })),
    );
  }

  function startEdit(event?: MouseEvent) {
    if (disabled || view || editor.action !== "edit") return;
    if (event?.currentTarget instanceof HTMLButtonElement)
      opener = event.currentTarget;
    questions = survey ? $state.snapshot(survey.questions) : [newQuestion()];
    if (focusQuestion) expandedQuestions.add(focusQuestion.id);
    choiceDisplays = { ...displays };
    baseline = {
      editor,
      confirmedSurvey: $state.snapshot(editor.confirmedSurvey),
      openingQuestions: questionSignature(),
    };
    view = { kind: "edit" };
    saveFailed = false;
  }

  function close() {
    cancelPaste();
    view = undefined;
    baseline = undefined;
    questions = [];
    expandedQuestions.clear();
    attemptedFields = undefined;
    saveFailed = false;
  }

  async function focusField(fieldId: string) {
    const current = view;
    if (questions.some(({ id }) => id === fieldId))
      expandedQuestions.add(fieldId);
    await tick();
    if (view !== current) return;
    const field = document.getElementById(`${id}-${fieldId}`);
    if (current?.kind === "preview")
      field?.closest("[data-dialog-scroll-body]")?.scrollTo({ top: 0 });
    field?.focus({ preventScroll: current?.kind === "preview" });
  }

  function addQuestion() {
    const question = newQuestion();
    keepUnfinishedQuestionsOpen();
    questions.push(question);
    void focusField(question.id);
  }

  function keepUnfinishedQuestionsOpen() {
    for (const question of questions) {
      if (question.prompt.trim()) expandedQuestions.delete(question.id);
      else if (questions.length === 1) expandedQuestions.add(question.id);
    }
  }

  function addOption(question: ProjectSurveyQuestion) {
    const option = newOption();
    question.options.push(option);
    void focusField(`${question.id}-${option.id}`);
  }

  function canFillOption({
    question,
    option,
  }: {
    question: ProjectSurveyQuestion;
    option: ProjectSurveyQuestion["options"][number];
  }) {
    return (
      !option.label.trim() &&
      !option.allowsText &&
      !confirmedQuestions.get(question.id)?.optionsById.has(option.id)
    );
  }

  function addOther(question: ProjectSurveyQuestion) {
    const label = m.survey_other();
    const existing = question.options.find(
      (option) => option.label.trim().toLowerCase() === label.toLowerCase(),
    );
    const last = question.options.at(-1);
    const empty =
      last && canFillOption({ question, option: last }) ? last : undefined;
    const option: ProjectSurveyQuestion["options"][number] =
      existing ?? empty ?? newOption();
    if (!existing) option.label = label;
    option.allowsText = true;
    if (!existing && !empty) question.options.push(option);
    void focusField(`${question.id}-${option.id}`);
  }

  let pasteTarget = $state.raw<ProjectSurveyQuestion>();
  let pasteText = $state("");
  const pastedLabels = $derived(
    pasteText
      .split(/\r\n?|\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
  const pasteError = $derived.by(() => {
    if (!pasteTarget) return;
    const seen = new SvelteSet(
      pasteTarget.options.map(({ label }) => label.trim().toLowerCase()),
    );
    for (const label of pastedLabels) {
      if (label.length > MAX_LENGTH_SURVEY_OPTION)
        return surveyTextError({ field: "label", issue: "too_big" });
      if (!isPostgresText(label)) return m.survey_text_invalid();
      const key = label.toLowerCase();
      if (seen.has(key)) return m.survey_option_duplicate();
      seen.add(key);
    }
  });

  function cancelPaste() {
    pasteTarget = undefined;
    pasteText = "";
  }

  function addPastedOptions() {
    const question = pasteTarget;
    if (!question || readOnly || pasteError || !pastedLabels.length) return;
    const empty = question.options.filter((option) =>
      canFillOption({ question, option }),
    );
    for (const [index, label] of pastedLabels.entries()) {
      const option = empty.at(index);
      if (option) option.label = label;
      else question.options.push({ ...newOption(), label });
    }
    cancelPaste();
  }

  function move({
    items,
    index,
    offset,
    fieldId,
  }: {
    items: DraftField[];
    index: number;
    offset: number;
    fieldId: string;
  }) {
    const [item] = items.splice(index, 1);
    items.splice(index + offset, 0, item);
    void focusField(fieldId);
  }

  function addExample(kind: Parameters<typeof createProjectSurveyExample>[0]) {
    const question = createProjectSurveyExample(kind);
    const starter = questions.at(0);
    if (
      !baseline?.editor.survey &&
      questions.length === 1 &&
      starter?.prompt === "" &&
      starter.multiple &&
      !starter.required &&
      starter.minSelections === 1 &&
      starter.maxSelections === undefined &&
      starter.isPublicAggregateSuppressionEnabled &&
      starter.options.length === 2 &&
      starter.options.every(
        (option) => option.label === "" && !option.allowsText,
      )
    ) {
      questions = [question];
    } else {
      keepUnfinishedQuestionsOpen();
      questions.push(question);
    }
    void focusField(question.id);
  }

  function removeItem({
    items,
    index,
    questionId,
  }: {
    items: { id: string }[];
    index: number;
    questionId?: string;
  }) {
    const [removed] = items.splice(index, 1);
    if (!questionId) expandedQuestions.delete(removed.id);
    const next = items.at(index) ?? items.at(-1);
    if (next)
      void focusField(questionId ? `${questionId}-${next.id}` : next.id);
  }

  async function focusInvalidField() {
    const current = view;
    const firstInvalid = questions.find((_, index) => questionErrors?.[index]);
    if (firstInvalid) expandedQuestions.add(firstInvalid.id);
    attemptedFields = new WeakSet(
      questions.flatMap((question) => [question, ...question.options]),
    );
    await tick();
    if (view !== current || current?.kind !== "edit") return;
    const form = document.getElementById(`${id}-form`);
    form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  function preview() {
    if (!parsedDraft.success) {
      void focusInvalidField();
      return;
    }
    view = {
      kind: "preview",
      survey: parsedDraft.data,
      page: 0,
      fromEditor: true,
    };
    saveFailed = false;
    void focusField("page-0");
  }

  function goToPage(index: number) {
    if (view?.kind !== "preview") return;
    view = { ...view, page: index };
    void focusField(`page-${index}`);
  }

  function back() {
    const previous = view?.kind;
    view = { kind: "edit" };
    saveFailed = false;
    void focusField(previous === "preview" ? "open-preview" : "open-remove");
  }

  const canGoBack = $derived(
    view?.kind === "remove" || (view?.kind === "preview" && view.fromEditor),
  );
  const surveyTitle = $derived(
    scope === "conversation"
      ? m.activity_survey_title()
      : m.project_survey_heading(),
  );
  const editHelp = $derived(
    baseline?.editor.scope === "conversation"
      ? m.activity_survey_stage_help({
          done: m.authoring_done(),
          save: baseline.editor.saveLabel,
        })
      : m.project_survey_stage_help(),
  );

  function advancePreview() {
    if (view?.kind !== "preview") return;
    if (view.page + 1 < view.survey.questions.length) goToPage(view.page + 1);
    else if (!view.fromEditor) close();
    else back();
  }

  function applyDraft(source: "edit" | "remove") {
    if (saveDisabled || !baseline || view?.kind !== source) return false;
    saveFailed = false;
    let survey: SurveyValue;
    if (source === "edit") {
      if (!parsedDraft.success) {
        void focusInvalidField();
        return false;
      }
      survey = parsedDraft.data;
    }
    const { editor: target, confirmedSurvey } = baseline;
    try {
      if (target.scope === "conversation") {
        target.apply(
          survey && finalizeSurveyEdit({ confirmedSurvey, survey }),
          $state.snapshot(choiceDisplays),
        );
      } else target.apply(survey);
      return true;
    } catch {
      saveFailed = true;
      return false;
    }
  }
  function submit(source: "edit" | "remove") {
    if (applyDraft(source)) close();
    else if (saveFailed) void focusField("error");
  }
  async function saveOnExit(exitingThroughNavigation: boolean) {
    if (saveDisabled) return false;
    if (!stagedProjectEditor) return applyDraft("edit");
    if (!exitingThroughNavigation) return undefined;
    if (view?.kind === "remove")
      return stagedProjectEditor.saveOnNavigation(undefined);
    if (parsedDraft.success)
      return stagedProjectEditor.saveOnNavigation(parsedDraft.data);
    return false;
  }
</script>

{#snippet moveControls(
  name: string,
  index: number,
  length: number,
  change: (offset: number) => void,
)}
  <div class="flex items-center justify-end gap-1">
    <Button
      variant="quiet"
      size="icon"
      class="size-11"
      aria-label={m.authoring_move_statement_up({ name })}
      disabled={index === 0}
      onclick={() => {
        change(-1);
      }}
    >
      <span class="icon-[lucide--arrow-up] size-4" aria-hidden="true"></span>
    </Button>
    <Button
      variant="quiet"
      size="icon"
      class="size-11"
      aria-label={m.authoring_move_statement_down({ name })}
      disabled={index === length - 1}
      onclick={() => {
        change(1);
      }}
    >
      <span class="icon-[lucide--arrow-down] size-4" aria-hidden="true"></span>
    </Button>
  </div>
{/snippet}

{#snippet fieldError(errorId: string, message: string)}
  <p id={errorId} class="text-sm text-red-darkest">{message}</p>
{/snippet}

{#if editor.action === "view" && !survey}
  <p class="text-ink-light">{m.survey_empty()}</p>
{:else if editor.action === "view"}
  <Button
    id={`${id}-trigger`}
    variant="neutral"
    size="control"
    class="justify-self-start"
    aria-haspopup="dialog"
    {disabled}
    onclick={startPreview}
  >
    <Icon name="eye" size={18} />{m.survey_view()}
  </Button>
{:else}
  <div
    class="
      flex min-w-0 items-center gap-1 rounded-lg border border-sky-lighter
      bg-sky-white
    "
  >
    <Button
      id={`${id}-trigger`}
      variant="neutral"
      size="control"
      class="min-h-[54px] min-w-0 flex-1 justify-start border-0 text-start"
      {disabled}
      {...editor.action === "link"
        ? { href: editor.href }
        : {
            "aria-haspopup": "dialog",
            onclick: startEdit,
          }}
    >
      <Icon name="list" size={18} />
      <span class="min-w-0 flex-1 wrap-anywhere whitespace-normal">
        {#if questionCount}
          {questionCount === 1
            ? m.project_survey_one_question({ count: formatExactAmount(1) })
            : m.project_survey_many_questions({
                count: formatExactAmount(questionCount),
              })}
          · {editor.action === "link"
            ? m.survey_view()
            : m.survey_edit_questions()}
        {:else if editor.action === "link"}
          {m.survey_empty()}
        {:else}
          {m.survey_add()}
        {/if}
      </span>
      {#if !questionCount && editor.action === "edit"}
        <Icon name="plus" size={16} />
      {/if}
    </Button>
    {#if questionCount}
      <Button
        variant="quiet"
        size="icon"
        class="me-2"
        aria-haspopup="dialog"
        aria-label={m.authoring_preview()}
        title={m.authoring_preview()}
        {disabled}
        onclick={startPreview}><Icon name="eye" size={18} /></Button
      >
    {/if}
  </div>
{/if}

{#snippet previewExit()}
  <PreviewExitLabel />
{/snippet}

<EditorDialog
  internal
  reopen={baseline ? startEdit : startPreview}
  variant={view?.kind === "preview" ? "survey-question" : "survey-editor"}
  previewExit={view?.kind === "preview" ? previewExit : undefined}
  headingRole={confirmation
    ? "confirmation"
    : view?.kind === "preview"
      ? "hidden"
      : undefined}
  dirty={!!baseline &&
    (questionSignature() !== baseline.openingQuestions ||
      (!!stagedProjectEditor && view?.kind === "remove"))}
  saveConfirmation={stagedProjectEditor?.saveConfirmation}
  onNavigationDiscard={stagedProjectEditor?.discardOnNavigation}
  saveOnExit={stagedProjectEditor
    ? {
        save: saveOnExit,
        validate: () => view?.kind === "remove" || parsedDraft.success,
        focusInvalid: () => {
          if (view?.kind === "preview") back();
          void focusInvalidField();
        },
        disabled: saveDisabled,
        description: stagedProjectEditor.saveDescription,
        getErrorMessage: stagedProjectEditor.navigationError,
        navigationOnly: true,
      }
    : view?.kind === "edit"
      ? {
          save: saveOnExit,
          validate: () => parsedDraft.success,
          focusInvalid: focusInvalidField,
          disabled: saveDisabled,
        }
      : undefined}
  backAction={canGoBack
    ? {
        label: surveyTitle,
        dismiss: back,
        reopen: view?.kind === "preview" ? preview : undefined,
      }
    : undefined}
  {dir}
  title={view?.kind === "preview"
    ? m.authoring_preview()
    : view?.kind === "remove"
      ? m.survey_remove()
      : surveyTitle}
  closeLabel={m.workspace_dialog_close()}
  footerInset="action"
  bind:open={
    () => view !== undefined,
    (value: boolean) => {
      if (!value) close();
    }
  }
  contentProps={{
    onOpenAutoFocus: (event: Event) => {
      if (
        focusQuestion &&
        (view?.kind === "edit" || view?.kind === "preview")
      ) {
        const prompt = document.getElementById(
          view.kind === "preview"
            ? `${id}-page-${view.page}`
            : `${id}-${focusQuestion.id}`,
        );
        if (prompt) {
          event.preventDefault();
          prompt.focus();
        }
      }
    },
    onCloseAutoFocus: (event: Event) => {
      if (view) {
        event.preventDefault();
        return;
      }
      const target =
        opener?.isConnected && !opener.disabled
          ? opener
          : document.getElementById(`${id}-trigger`);
      if (
        (target instanceof HTMLButtonElement && !target.disabled) ||
        (target instanceof HTMLAnchorElement && target.hasAttribute("href"))
      ) {
        event.preventDefault();
        // A bookmark opens without a click and its trigger may be off screen.
        target.focus({ preventScroll: target === opener });
      }
    },
  }}
>
  {#if baseline}
    {#if lockMessage}<p role="status">{lockMessage}</p>{/if}
    {@render readFeedback?.()}
  {/if}
  {#if view && baseline}
    {@const showActionsFirst =
      !baseline.editor.survey && questions.length === 1}
    <form
      id={`${id}-form`}
      hidden={view.kind !== "edit"}
      class={[
        "@container/survey min-w-0 grid-cols-1 gap-3 pt-3",
        view.kind === "edit" && "grid",
      ]}
      novalidate
      aria-describedby={`${id}-edit-help`}
      onsubmit={(event) => {
        event.preventDefault();
        submit("edit");
      }}
    >
      <div class="grid gap-1">
        <p id={`${id}-edit-help`} class="text-sm text-ink-light">{editHelp}</p>
        <RequiredFieldsNote />
      </div>
      {#snippet questionActions()}
        <div class={[actionGroup, "items-center gap-2"]}>
          <Button
            variant="neutral"
            size="control"
            disabled={readOnly}
            onclick={addQuestion}
          >
            <Icon name="plus" size={16} />{m.project_survey_add_question()}
          </Button>
          <div
            role="group"
            aria-labelledby={`${id}-suggestions`}
            class="flex min-w-0 flex-wrap items-center gap-2"
          >
            <span id={`${id}-suggestions`} class="font-medium"
              >{m.project_survey_suggestions()}</span
            >
            {#each examples as example (example.kind)}
              <Button
                variant="neutral"
                size="control"
                class="rounded-full"
                disabled={readOnly}
                onclick={() => {
                  addExample(example.kind);
                }}
              >
                {example.label}<Icon name="plus" size={14} />
              </Button>
            {/each}
          </div>
        </div>
      {/snippet}
      {#if showActionsFirst}{@render questionActions()}{/if}
      {#each questions as question, qi (question.id)}
        {@const original = confirmedQuestions.get(question.id)}
        {@const confirmed = original?.question}
        {@const fieldId = `${id}-${question.id}`}
        {@const errors = attemptedFields?.has(question)
          ? questionErrors?.[qi]?.properties
          : undefined}
        {@const promptError = surveyTextError({
          field: "prompt",
          issue: errors?.prompt?.errors[0],
        })}
        {@const invalidMin = !!errors?.minSelections}
        {@const invalidMax = !!errors?.maxSelections}
        {@const name = m.project_survey_question({
          number: formatExactAmount(qi + 1),
        })}
        {@const format = question.geography
          ? formats.geography
          : question.multiple
            ? formats.multiple
            : formats.single}
        {@const expanded =
          questions.length === 1 || expandedQuestions.has(question.id)}
        <SurveyQuestionEditor
          {scope}
          index={qi}
          prompt={question.prompt}
          format={format.label}
          {expanded}
          invalid={!!errors}
          disabled={readOnly}
          ontoggle={() => {
            if (expanded) expandedQuestions.delete(question.id);
            else expandedQuestions.add(question.id);
          }}
          onremove={questions.length > 1
            ? () => {
                removeItem({ items: questions, index: qi });
              }
            : undefined}
        >
          {#snippet orderControls()}
            {#if scope === "conversation"}
              {@render moveControls(name, qi, questions.length, (offset) => {
                move({
                  items: questions,
                  index: qi,
                  offset,
                  fieldId: question.id,
                });
              })}
            {/if}
          {/snippet}
          <Field
            label={name}
            hideLabel={questions.length > 1}
            error={promptError}
            bind:value={
              () => question.prompt,
              (prompt: string) => {
                question.prompt = prompt;
                if (prompt.trim() === confirmed?.prompt.trim())
                  delete question.textChangeIsSemantic;
              }
            }
            inputProps={{
              id: fieldId,
              maxlength: MAX_LENGTH_SURVEY_QUESTION,
              required: true,
            }}
          />
          {#if confirmed && question.prompt.trim() !== confirmed.prompt.trim()}
            <SurveyMeaningChangeField
              label={m.survey_invalidate_question()}
              hint={m.survey_invalidate_question_hint()}
              disabled={readOnly}
              bind:textChangeIsSemantic={question.textChangeIsSemantic}
            />
          {/if}
          <div
            class="
              grid min-w-0 grid-cols-1 items-start gap-4
              @2xl/survey:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]
              @2xl/survey:grid-rows-[auto_1fr] @2xl/survey:gap-x-5
              @2xl/survey:gap-y-2
            "
          >
            <div class="grid min-w-0 grid-cols-1 gap-2">
              <Select
                type="single"
                variant="field"
                {dir}
                disabled={readOnly}
                items={formatItems}
                label={m.gathering_format_preset()}
                placeholder={m.gathering_format_preset()}
                value={format.value}
                onValueChange={(value: Format | undefined) => {
                  changeFormat({ question, value });
                }}
              />
              {#if scope === "conversation" && !question.geography}
                <Select
                  type="single"
                  variant="field"
                  {dir}
                  disabled={readOnly}
                  label={m.activity_survey_display()}
                  placeholder={m.activity_survey_auto()}
                  items={[
                    { value: "auto", label: m.activity_survey_auto() },
                    { value: "list", label: m.collection_list() },
                    { value: "dropdown", label: m.activity_survey_dropdown() },
                  ]}
                  value={choiceDisplays[question.id] ?? "auto"}
                  onValueChange={(value: string | undefined) => {
                    if (
                      value === "list" ||
                      value === "dropdown" ||
                      value === "auto"
                    )
                      choiceDisplays[question.id] = value;
                  }}
                />
              {/if}
              <CheckboxField
                label={m.survey_participant_answer_required()}
                disabled={readOnly}
                bind:checked={question.required}
              />
              {#if question.multiple && !question.geography}
                <fieldset class="w-full min-w-0">
                  <legend class="text-sm font-medium text-ink-dark">
                    {m.project_survey_selection_limits()}
                  </legend>
                  <div
                    class="
                      grid grid-cols-2 items-end gap-3 pt-2 text-sm
                      wrap-anywhere text-ink-base
                    "
                  >
                    <NumberField
                      label={m.project_survey_limit_min()}
                      class="
                        min-h-11 w-full min-w-0 px-2.5 text-base
                        aria-invalid:border-red-darkest
                      "
                      required
                      min={1}
                      max={question.options.length}
                      step={1}
                      aria-invalid={invalidMin || undefined}
                      aria-describedby={invalidMin
                        ? `${fieldId}-limits-error`
                        : undefined}
                      value={displayLimit(question.minSelections)}
                      oninput={(event: LimitInputEvent) => {
                        question.minSelections =
                          event.currentTarget.valueAsNumber;
                      }}
                    />
                    <NumberField
                      label={m.project_survey_limit_max()}
                      class="
                        min-h-11 w-full min-w-0 px-2.5 text-base
                        aria-invalid:border-red-darkest
                      "
                      placeholder={m.project_survey_no_limit()}
                      min={displayLimit(question.minSelections) ?? 1}
                      max={question.options.length}
                      step={1}
                      aria-invalid={invalidMax || undefined}
                      aria-describedby={invalidMax
                        ? `${fieldId}-limits-error`
                        : undefined}
                      value={displayLimit(question.maxSelections)}
                      oninput={(event: LimitInputEvent) => {
                        question.maxSelections = readMaximum(
                          event.currentTarget,
                        );
                      }}
                    />
                  </div>
                  {#if invalidMin || invalidMax}
                    {@render fieldError(
                      `${fieldId}-limits-error`,
                      m.project_survey_limits_invalid(),
                    )}
                  {/if}
                </fieldset>
              {/if}
            </div>
            <div
              class="
                @container/answers grid min-w-0 grid-cols-1 gap-2 border-t
                border-sky-lighter pt-3
                @2xl/survey:row-span-2 @2xl/survey:border-t-0 @2xl/survey:pt-0
              "
            >
              {#if question.geography}
                <SurveyGeographyEditor
                  {dir}
                  disabled={readOnly}
                  geography={question.geography}
                  invalid={!!errors?.geography || !!errors?.options}
                  onapply={(configuration: SurveyGeography) => {
                    question.geography = configuration;
                    question.options = [];
                  }}
                />
              {:else}
                <FieldLabel text={m.project_survey_answer_options()} required />
                {#if !question.options.some((option) => option.allowsText)}
                  <p
                    class="
                      hidden items-center gap-2 text-sm text-ink-light
                      pointer-coarse:flex
                    "
                  >
                    <span
                      class="icon-[lucide--text-cursor-input] size-5 shrink-0"
                      aria-hidden="true"
                    ></span>
                    {m.survey_allow_option_text()}
                  </p>
                {/if}
                {#each question.options as option, oi (option.id)}
                  {@const confirmedOption = original?.optionsById.get(
                    option.id,
                  )}
                  {@const optionName = m.project_survey_option({
                    number: formatExactAmount(oi + 1),
                  })}
                  {@const optionId = `${fieldId}-${option.id}`}
                  {@const optionError = surveyTextError({
                    field: "label",
                    issue: attemptedFields?.has(option)
                      ? errors?.options?.items?.[oi]?.properties?.label
                          ?.errors[0]
                      : undefined,
                  })}
                  <SurveyOptionEditor
                    bind:option={question.options[oi]}
                    {confirmedOption}
                    {optionId}
                    index={oi}
                    multiple={question.multiple}
                    disabled={readOnly}
                    error={optionError}
                    onpaste={(event: ClipboardEvent) => {
                      if (!canFillOption({ question, option })) return;
                      const text = event.clipboardData?.getData("text/plain");
                      if (!text || !/[\r\n]/.test(text.trim())) return;
                      event.preventDefault();
                      pasteText = text;
                      pasteTarget = question;
                    }}
                    onremove={question.options.length > 2
                      ? () => {
                          removeItem({
                            items: question.options,
                            index: oi,
                            questionId: question.id,
                          });
                        }
                      : undefined}
                  >
                    {#snippet orderControls()}
                      {#if scope === "conversation"}
                        {@render moveControls(
                          optionName,
                          oi,
                          question.options.length,
                          (offset) => {
                            move({
                              items: question.options,
                              index: oi,
                              offset,
                              fieldId: `${question.id}-${option.id}`,
                            });
                          },
                        )}
                      {/if}
                    {/snippet}
                  </SurveyOptionEditor>
                {/each}
                <div class={[actionGroup, "gap-2"]}>
                  <Button
                    variant="neutral"
                    size="control"
                    onclick={() => {
                      addOption(question);
                    }}
                  >
                    <Icon
                      name="plus"
                      size={16}
                    />{m.project_survey_add_option()}
                  </Button>
                  <Button
                    variant="neutral"
                    size="control"
                    onclick={() => {
                      addOther(question);
                    }}
                  >
                    <Icon name="plus" size={16} />{m.survey_add_other()}
                  </Button>
                  <Button
                    variant="neutral"
                    size="control"
                    aria-haspopup="dialog"
                    onclick={() => {
                      pasteTarget = question;
                    }}
                  >
                    {m.survey_paste_options()}
                  </Button>
                </div>
              {/if}
            </div>
            <div class="min-w-0">
              <ProjectSurveyPrivacyField
                {dir}
                disabled={readOnly ||
                  confirmed?.isPublicAggregateSuppressionEnabled === true}
                bind:enabled={question.isPublicAggregateSuppressionEnabled}
              />
            </div>
          </div>
        </SurveyQuestionEditor>
      {/each}
      {#if !showActionsFirst}{@render questionActions()}{/if}
      <div class={[actionGroup, "items-center justify-between gap-4"]}>
        <Button
          id={`${id}-open-preview`}
          variant="neutral"
          size="icon"
          class="
            size-11
            @2xl/survey:w-auto @2xl/survey:px-4
          "
          aria-label={m.authoring_preview()}
          title={m.authoring_preview()}
          onclick={preview}
        >
          <Icon name="eye" />
          <span
            class="
              hidden
              @2xl/survey:inline
            "
          >
            {m.activity_preview_title()}
          </span>
        </Button>
        {#if baseline.editor.survey}
          <Button
            id={`${id}-open-remove`}
            variant="danger"
            size="control"
            disabled={readOnly}
            onclick={() => {
              view = { kind: "remove" };
              saveFailed = false;
              void focusField("remove");
            }}
            ><span class="icon-[lucide--trash-2] size-4" aria-hidden="true"
            ></span>{m.survey_remove()}</Button
          >
        {/if}
      </div>
    </form>
  {/if}
  {#if view?.kind === "preview"}
    {#if view.page === 0}
      <h3 class="text-lg font-semibold">
        {m.participant_survey_welcome_title()}
      </h3>
      <p class="mt-1 text-ink-light">{m.participant_survey_welcome_intro()}</p>
    {/if}
    <ProjectSurveyProgress
      completed={view.page}
      total={view.survey.questions.length}
    />
    <div class="pt-2">
      <ProjectSurveyPreview
        bind:this={previewForm}
        displays={view.fromEditor ? choiceDisplays : displays}
        question={view.survey.questions.at(view.page)}
        page={view.page}
        {id}
        {dir}
        onadvance={advancePreview}
      />
    </div>
  {:else if view?.kind === "remove"}
    <div id={`${id}-remove`} tabindex="-1" class="grid gap-2">
      <p
        >{scope === "conversation"
          ? m.activity_survey_remove_confirm()
          : m.project_survey_remove_confirm()}</p
      >
      {#if stagedProjectEditor}
        <p class="text-sm text-ink-light">{m.project_survey_stage_help()}</p>
      {/if}
    </div>
  {/if}
  <Dialog
    internal
    {dir}
    title={m.survey_paste_options()}
    bind:open={
      () => !!pasteTarget,
      (open) => {
        if (!open) cancelPaste();
      }
    }
    contentProps={{
      onOpenAutoFocus(event: Event) {
        const textarea = document.getElementById(`${id}-paste`);
        if (textarea) {
          event.preventDefault();
          textarea.focus();
        }
      },
    }}
  >
    <Field
      multiline
      label={m.project_survey_answer_options()}
      hint={m.survey_paste_options_hint()}
      error={pasteError}
      textareaProps={{ id: `${id}-paste`, rows: 8 }}
      bind:value={pasteText}
    />
    {#snippet footer()}
      <Button variant="neutral" size="control" onclick={cancelPaste}>
        {m.project_create_cancel()}
      </Button>
      <Button
        variant="solid"
        size="control"
        disabled={readOnly || !!pasteError || !pastedLabels.length}
        onclick={addPastedOptions}
      >
        {m.survey_add_options({ count: pastedLabels.length })}
      </Button>
    {/snippet}
  </Dialog>
  {#if saveFailed}
    <p
      id={`${id}-error`}
      tabindex="-1"
      role="alert"
      class="mt-3 text-red-darkest"
    >
      {m.project_survey_save_error()}
    </p>
  {/if}
  {#snippet footer(requestClose)}
    {#if view?.kind === "edit"}
      <Button variant="neutral" size="control" onclick={requestClose}
        >{m.project_create_cancel()}</Button
      >
      <Button
        type="submit"
        id={`${id}-save`}
        form={`${id}-form`}
        disabled={saveDisabled}
        variant="solid"
        size="control"
        >{stagedProjectEditor
          ? m.project_survey_apply()
          : m.authoring_done()}</Button
      >
    {:else if view?.kind === "preview"}
      {@const current = view}
      <ProjectSurveyNavigation
        backDisabled={current.page === 0}
        disabled={!previewForm?.canAdvance()}
        form={`${id}-preview-form`}
        nextLabel={current.page + 1 === current.survey.questions.length
          ? m.project_survey_finish_preview()
          : m.authoring_next()}
        onprevious={() => {
          goToPage(current.page - 1);
        }}
      />
    {:else if view?.kind === "remove"}
      <Button variant="neutral" size="control" onclick={back}
        >{m.project_survey_back()}</Button
      >
      <Button
        variant="danger"
        size="control"
        onclick={() => {
          submit("remove");
        }}
        disabled={saveDisabled}
        ><span class="icon-[lucide--trash-2] size-4" aria-hidden="true"
        ></span>{m.survey_remove()}</Button
      >
    {/if}
  {/snippet}
</EditorDialog>
