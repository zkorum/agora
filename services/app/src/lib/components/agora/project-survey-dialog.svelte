<script lang="ts">
  import { onMount, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { retainsSurveyCompletion } from "$logic/agora/project-survey.js";
  import { createProjectSurveyExample } from "$logic/agora/project-survey-examples.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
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
    MAX_LENGTH_SURVEY_OPTION,
    MAX_LENGTH_SURVEY_QUESTION,
  } from "../../../../../shared/src/shared.js";
  import EditorDialog from "./editor-dialog.svelte";
  import { participantSurveyHeading } from "./participant-survey-heading.js";
  import ProjectSurveyNavigation from "./project-survey-navigation.svelte";
  import ProjectSurveyPreview from "./project-survey-preview.svelte";
  import ProjectSurveyPrivacyField from "./project-survey-privacy-field.svelte";
  import { pinnedQuestion } from "./ranking-source-navigation.js";
  import SurveyMeaningChangeField from "./survey-meaning-change-field.svelte";

  type SurveyValue = ProjectSurvey | undefined;
  type DraftField =
    ProjectSurveyQuestion | ProjectSurveyQuestion["options"][number];
  type Editor = { action: "edit" } & (
    | {
        scope: "project";
        survey: SurveyValue;
        save: (change: {
          survey: SurveyValue;
          expectedSurvey: SurveyValue;
        }) => Promise<boolean>;
      }
    | {
        scope: "activity";
        survey: SurveyValue;
        confirmedSurvey: SurveyValue;
        apply: (value: SurveyValue) => void;
      }
  );
  type SurveyControl =
    | Editor
    | { action: "link"; scope: "project"; survey: SurveyValue; href: string }
    | { action: "view"; scope: "activity"; survey: ProjectSurvey };
  let {
    editor,
    dir,
    disabled,
    initialQuestion,
  }: {
    editor: SurveyControl;
    dir: "rtl" | "ltr";
    disabled: boolean;
    initialQuestion?: { questionId: string; version: number };
  } = $props();
  const { scope, survey } = $derived(editor);
  const questionCount = $derived(survey?.questions.length ?? 0);

  type LimitInputEvent = Event & { currentTarget: HTMLInputElement };
  type View =
    | { kind: "edit" | "remove" }
    | { kind: "review"; saveProject: () => Promise<boolean> }
    | {
        kind: "preview";
        survey: ProjectSurvey;
        page: number;
        fromEditor: boolean;
      };
  const id = $props.id();
  let opener: HTMLButtonElement | undefined;
  let view = $state.raw<View>();
  let baseline = $state.raw<{
    editor: Editor;
    confirmedSurvey: SurveyValue;
    openingQuestions: string;
  }>();
  let questions = $state<ProjectSurveyQuestion[]>([]);
  let saveFailed = $state(false);
  let pending = $state(false);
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
  const formats = $derived([
    { value: "single", label: m.project_survey_single() },
    { value: "multiple", label: m.project_survey_multiple() },
  ] as const);
  const examples = $derived([
    { kind: "age", label: m.project_survey_age() },
    { kind: "location", label: m.project_survey_location() },
    { kind: "gender", label: m.project_survey_gender() },
  ] as const);

  function newOption() {
    return { id: crypto.randomUUID(), label: "" };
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

  function startPreview(event: MouseEvent) {
    if (disabled || pending || view || !survey?.questions.length) return;
    if (event.currentTarget instanceof HTMLButtonElement)
      opener = event.currentTarget;
    view = { kind: "preview", survey, page: 0, fromEditor: false };
  }

  onMount(() => {
    const question = pinnedQuestion({ survey, pin: initialQuestion });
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
  function startEdit(event?: MouseEvent) {
    if (disabled || pending || view || editor.action !== "edit") return;
    if (event?.currentTarget instanceof HTMLButtonElement)
      opener = event.currentTarget;
    // The working copy may already include staged activity edits. Compare it
    // to what was confirmed when editing began, including on save retries.
    questions = survey ? $state.snapshot(survey.questions) : [newQuestion()];
    baseline = {
      editor,
      confirmedSurvey: $state.snapshot(
        editor.scope === "project" ? editor.survey : editor.confirmedSurvey,
      ),
      openingQuestions: JSON.stringify(questions),
    };
    view = { kind: "edit" };
    saveFailed = false;
  }

  function close() {
    view = undefined;
    baseline = undefined;
    questions = [];
    attemptedFields = undefined;
    saveFailed = false;
  }

  async function focusField(fieldId: string) {
    const current = view;
    await tick();
    if (view === current) document.getElementById(`${id}-${fieldId}`)?.focus();
  }

  function addQuestion() {
    const question = newQuestion();
    questions.push(question);
    void focusField(question.id);
  }

  function addOption(question: ProjectSurveyQuestion) {
    const option = newOption();
    question.options.push(option);
    void focusField(`${question.id}-${option.id}`);
  }

  function addExample(kind: Parameters<typeof createProjectSurveyExample>[0]) {
    const question = createProjectSurveyExample(kind);
    const starter = questions.at(0);
    // Replace only the untouched initial placeholder, not partially configured questions.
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
      starter.options.every((option) => option.label === "")
    ) {
      questions = [question];
    } else questions.push(question);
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
    items.splice(index, 1);
    const next = items.at(index) ?? items.at(-1);
    if (next)
      void focusField(questionId ? `${questionId}-${next.id}` : next.id);
  }

  async function focusInvalidField() {
    const current = view;
    attemptedFields = new WeakSet(
      questions.flatMap((question) => [question, ...question.options]),
    );
    await tick();
    if (view !== current || current?.kind !== "edit") return;
    const form = document.getElementById(`${id}-form`);
    form
      ?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
      ?.focus();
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
    void focusField(
      previous === "review"
        ? "save"
        : previous === "preview"
          ? "open-preview"
          : "open-remove",
    );
  }

  const canGoBack = $derived(
    view?.kind === "review" ||
      view?.kind === "remove" ||
      (view?.kind === "preview" && view.fromEditor),
  );

  function advancePreview() {
    if (view?.kind !== "preview") return;
    if (view.page + 1 < view.survey.questions.length) goToPage(view.page + 1);
    else if (!view.fromEditor) close();
    else back();
  }

  const projectEditAction = $derived.by(() => {
    if (
      view?.kind !== "edit" ||
      baseline?.editor.scope !== "project" ||
      !baseline.confirmedSurvey ||
      !parsedDraft.success
    )
      return "save";
    try {
      return retainsSurveyCompletion({
        previous: baseline.confirmedSurvey,
        next: finalizeSurveyEdit({
          confirmedSurvey: baseline.confirmedSurvey,
          survey: parsedDraft.data,
        }),
      })
        ? "save"
        : "review";
    } catch {
      // Finalizing can reject changes to a saved privacy flag or a version overflow.
      return "invalid";
    }
  });
  async function save(source: "edit" | "remove" | "review") {
    if (disabled || pending || !baseline || view?.kind !== source) return false;
    saveFailed = false;
    let survey: SurveyValue;
    if (view.kind === "edit") {
      if (!parsedDraft.success) {
        await focusInvalidField();
        return false;
      }
      survey = parsedDraft.data;
    }
    pending = true;
    try {
      let saveProject: () => Promise<boolean>;
      if (view.kind === "review") {
        saveProject = view.saveProject;
      } else {
        const { editor: target, confirmedSurvey: expectedSurvey } = baseline;
        if (target.scope === "activity") {
          // A ranking selected before the outer settings save must pin the
          // version that save will confirm, not the pre-edit question version.
          target.apply(
            survey &&
              finalizeSurveyEdit({ confirmedSurvey: expectedSurvey, survey }),
          );
          return true;
        }
        saveProject = () => target.save({ survey, expectedSurvey });
        if (projectEditAction === "invalid") {
          saveFailed = true;
          return false;
        }
        if (projectEditAction === "review") {
          // Confirmation and retry must submit exactly the project edit that was reviewed.
          view = { kind: "review", saveProject };
          void focusField("review-back");
          return false;
        }
      }
      if (await saveProject()) return true;
      saveFailed = true;
    } catch {
      saveFailed = true;
    } finally {
      pending = false;
    }
    return false;
  }
  async function submit(source: "edit" | "remove" | "review") {
    if (await save(source)) close();
    else if (saveFailed) void focusField("error");
  }
</script>

{#snippet fieldError(errorId: string, message: string)}
  <p id={errorId} class="text-sm text-red-darkest">{message}</p>
{/snippet}

{#if editor.action === "view"}
  <Button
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
      id={`${id}-edit-trigger`}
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
          · {m.survey_edit_questions()}
        {:else}
          {#if editor.action === "link"}{m.survey_empty()} ·
          {/if}
          {m.survey_add()}
        {/if}
      </span>
      {#if !questionCount}<Icon name="plus" size={16} />{/if}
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

<EditorDialog
  headingRole={view?.kind === "review" || view?.kind === "remove"
    ? "confirmation"
    : undefined}
  dirty={!!baseline && JSON.stringify(questions) !== baseline.openingQuestions}
  busy={pending}
  saveOnExit={view?.kind === "edit" &&
  baseline &&
  (baseline.editor.scope === "activity" || baseline.editor.survey) &&
  projectEditAction === "save"
    ? {
        save: () => save("edit"),
        validate: () => parsedDraft.success,
        focusInvalid: focusInvalidField,
        disabled,
      }
    : undefined}
  backOnDismiss={canGoBack ? back : undefined}
  {dir}
  title={view?.kind === "preview"
    ? m.authoring_preview()
    : view?.kind === "review"
      ? m.project_survey_review_confirm_title()
      : scope === "activity"
        ? m.activity_survey_title()
        : m.project_survey_heading()}
  description={view?.kind === "preview"
    ? m.project_survey_preview_help()
    : view?.kind === "review"
      ? m.project_survey_review_confirm_description()
      : view?.kind === "edit"
        ? scope === "activity"
          ? m.activity_survey_edit_help()
          : m.activity_survey_project_help()
        : undefined}
  closeLabel={m.workspace_dialog_close()}
  footerInset="action"
  wide={view?.kind !== "review"}
  bind:open={
    () => view !== undefined,
    (value: boolean) => {
      if (!value) close();
    }
  }
  contentProps={{
    onOpenAutoFocus: (event: Event) => {
      if (initialQuestion && view?.kind === "edit") {
        const prompt = document.getElementById(
          `${id}-${initialQuestion.questionId}`,
        );
        if (prompt) {
          event.preventDefault();
          prompt.focus();
        }
      }
    },
    class:
      view?.kind === "review"
        ? "rounded-xl bg-sky-white"
        : "h-[min(880px,calc(100dvh-32px))] rounded-xl bg-sky-white md:px-8 [&>header]:border-b [&>header]:border-sky-lighter [&>header]:pb-4 [&_[data-dialog-scroll-body]]:flex-1",
    onCloseAutoFocus: (event: Event) => {
      if (view) {
        event.preventDefault();
        return;
      }
      const target =
        opener?.isConnected && !opener.disabled
          ? opener
          : document.getElementById(`${id}-edit-trigger`);
      if (
        (target instanceof HTMLButtonElement && !target.disabled) ||
        (target instanceof HTMLAnchorElement && target.hasAttribute("href"))
      ) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    },
  }}
>
  <!-- Keep native number inputs mounted behind removal confirmation: browsers
       do not expose partial text such as "-" for reconstruction on Back. -->
  {#if view?.kind === "edit" || view?.kind === "remove"}
    <form
      id={`${id}-form`}
      hidden={view.kind === "remove"}
      class={["min-w-0 grid-cols-1 gap-4", view.kind === "edit" && "grid"]}
      novalidate
      aria-busy={pending}
      aria-describedby={`${id}-requirements`}
      onsubmit={(event) => {
        event.preventDefault();
        void submit("edit");
      }}
    >
      <div class="grid gap-1">
        <p class="text-sm text-ink-base" id={`${id}-requirements`}>
          {m.survey_authoring_requirements()}
        </p>
        <RequiredFieldsNote />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-medium">{m.project_survey_suggestions()}</span>
        {#each examples as example (example.kind)}
          <Button
            variant="neutral"
            size="sm"
            class="rounded-full border-0 bg-sky-lightest"
            disabled={pending}
            onclick={() => {
              addExample(example.kind);
            }}
          >
            {example.label}<Icon name="plus" size={14} />
          </Button>
        {/each}
      </div>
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
        <fieldset
          aria-label={name}
          disabled={pending}
          class="
            grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-sky-lighter
            bg-sky-lightest p-4
            md:gap-4 md:p-6
          "
        >
          <div class="relative">
            <Field
              label={name}
              error={promptError}
              bind:value={
                () => question.prompt,
                (prompt: string) => {
                  question.prompt = prompt;
                  if (prompt.trim() === confirmed?.prompt.trim())
                    question.promptSemanticVersion =
                      confirmed.promptSemanticVersion;
                }
              }
              inputProps={{
                id: fieldId,
                maxlength: MAX_LENGTH_SURVEY_QUESTION,
                required: true,
              }}
            />
            {#if questions.length > 1}
              <Button
                variant="quiet"
                size="icon"
                class="absolute inset-e-0 -top-2"
                aria-label={m.project_survey_remove_question({
                  number: formatExactAmount(qi + 1),
                })}
                onclick={() => {
                  removeItem({ items: questions, index: qi });
                }}
                ><span class="icon-[lucide--trash-2] size-4" aria-hidden="true"
                ></span></Button
              >
            {/if}
          </div>
          {#if confirmed && question.prompt.trim() !== confirmed.prompt.trim()}
            <SurveyMeaningChangeField
              label={m.survey_invalidate_question()}
              hint={m.survey_invalidate_question_hint()}
              disabled={pending}
              confirmedVersion={confirmed.promptSemanticVersion}
              bind:version={question.promptSemanticVersion}
            />
          {/if}
          <div class="flex flex-wrap items-end gap-x-4 gap-y-1">
            <div class="w-60 max-w-full min-w-0">
              <Select
                type="single"
                variant="field"
                {dir}
                disabled={pending}
                items={formats}
                label={m.gathering_format_preset()}
                placeholder={m.gathering_format_preset()}
                value={question.multiple ? "multiple" : "single"}
                onValueChange={(value) => {
                  if (value === undefined) return;
                  question.multiple = value === "multiple";
                  if (!question.multiple) {
                    question.minSelections = 1;
                    delete question.maxSelections;
                  }
                }}
              />
            </div>
            <CheckboxField
              label={m.survey_participant_answer_required()}
              disabled={pending}
              bind:checked={question.required}
            />
          </div>
          {#if question.multiple}
            <fieldset
              class="
                w-full max-w-xs min-w-0 rounded-lg border border-sky-lighter
                px-3 pb-3
              "
            >
              <legend class="px-1 text-sm font-medium text-ink-dark">
                {m.project_survey_selection_limits()}
              </legend>
              <div
                class="
                  grid grid-cols-2 items-end gap-3 pt-2 text-sm wrap-anywhere
                  text-ink-base
                  [&_input]:px-2.5
                "
              >
                <NumberField
                  label={m.project_survey_limit_min()}
                  class="
                    min-h-11 w-full min-w-0 text-base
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
                    question.minSelections = event.currentTarget.valueAsNumber;
                  }}
                />
                <NumberField
                  label={m.project_survey_limit_max()}
                  class="
                    min-h-11 w-full min-w-0 text-base
                    aria-invalid:border-red-darkest
                  "
                  placeholder={m.project_survey_no_limit()}
                  min={displayLimit(question.minSelections) ?? 1}
                  max={question.options.length}
                  step={1}
                  aria-invalid={invalidMax || undefined}
                  aria-describedby={`${fieldId}-max-hint${invalidMax ? ` ${fieldId}-limits-error` : ""}`}
                  value={displayLimit(question.maxSelections)}
                  oninput={(event: LimitInputEvent) => {
                    question.maxSelections = readMaximum(event.currentTarget);
                  }}
                />
              </div>
              <p class="mt-1 text-sm text-ink-light" id={`${fieldId}-max-hint`}>
                {m.project_survey_max_hint()}
              </p>
              {#if invalidMin || invalidMax}
                {@render fieldError(
                  `${fieldId}-limits-error`,
                  m.project_survey_limits_invalid(),
                )}
              {/if}
            </fieldset>
          {/if}
          <ProjectSurveyPrivacyField
            {dir}
            disabled={pending ||
              confirmed?.isPublicAggregateSuppressionEnabled === true}
            bind:enabled={question.isPublicAggregateSuppressionEnabled}
          />
          <FieldLabel
            text={m.project_survey_answer_options()}
            size="base"
            required
          />
          {#each question.options as option, oi (option.id)}
            {@const confirmedOption = original?.optionsById.get(option.id)}
            {@const optionName = m.project_survey_option({
              number: formatExactAmount(oi + 1),
            })}
            {@const optionId = `${fieldId}-${option.id}`}
            {@const optionError = surveyTextError({
              field: "label",
              issue: attemptedFields?.has(option)
                ? errors?.options?.items?.[oi]?.properties?.label?.errors[0]
                : undefined,
            })}
            <div
              class="
                relative
                [&_label]:sr-only
              "
            >
              <Field
                label={optionName}
                placeholder={optionName}
                bind:value={
                  () => option.label,
                  (label: string) => {
                    option.label = label;
                    if (label.trim() === confirmedOption?.label.trim())
                      option.semanticVersion = confirmedOption.semanticVersion;
                  }
                }
                inputProps={{
                  id: optionId,
                  "aria-invalid": optionError ? true : undefined,
                  "aria-describedby": optionError
                    ? `${optionId}-error`
                    : undefined,
                  class: "ps-11 pe-12",
                  maxlength: MAX_LENGTH_SURVEY_OPTION,
                  required: true,
                }}
              />
              <span
                aria-hidden="true"
                class={[
                  `
                    pointer-events-none absolute inset-s-4 top-1/2 size-5
                    -translate-y-1/2 border border-sky-base
                  `,
                  question.multiple ? `rounded-sm` : `rounded-full`,
                ]}
              ></span>
              {#if question.options.length > 2}
                <Button
                  variant="quiet"
                  size="icon"
                  class="absolute inset-e-1 top-1/2 -translate-y-1/2"
                  aria-label={m.project_survey_remove_option({
                    number: formatExactAmount(oi + 1),
                  })}
                  onclick={() => {
                    removeItem({
                      items: question.options,
                      index: oi,
                      questionId: question.id,
                    });
                  }}
                  ><span
                    class="icon-[lucide--trash-2] size-4"
                    aria-hidden="true"
                  ></span></Button
                >
              {/if}
            </div>
            {#if optionError}
              {@render fieldError(`${optionId}-error`, optionError)}
            {/if}
            {#if confirmedOption && option.label.trim() !== confirmedOption.label.trim()}
              <SurveyMeaningChangeField
                label={m.survey_invalidate_option()}
                hint={m.survey_invalidate_option_hint()}
                disabled={pending}
                confirmedVersion={confirmedOption.semanticVersion}
                bind:version={option.semanticVersion}
              />
            {/if}
          {/each}
          <Button
            variant="neutral"
            size="control"
            class="justify-self-start"
            onclick={() => {
              addOption(question);
            }}
          >
            <Icon name="plus" size={16} />{m.project_survey_add_option()}
          </Button>
        </fieldset>
      {/each}
      <div class="flex flex-wrap gap-2">
        <Button
          variant="neutral"
          size="control"
          disabled={pending}
          onclick={addQuestion}
        >
          <Icon name="plus" size={16} />{m.project_survey_add_question()}
        </Button>
        <Button
          id={`${id}-open-preview`}
          variant="neutral"
          size="control"
          disabled={pending}
          onclick={preview}
        >
          {m.authoring_preview()}
        </Button>
        {#if baseline?.editor.survey}
          <Button
            id={`${id}-open-remove`}
            variant="danger"
            size="control"
            disabled={pending}
            onclick={() => {
              view = { kind: "remove" };
              saveFailed = false;
              void focusField("remove");
            }}>{m.survey_remove()}</Button
          >
        {/if}
      </div>
    </form>
  {/if}
  {#if view?.kind === "preview"}
    {@const heading = participantSurveyHeading({
      scope,
      isFirstQuestion: view.page === 0,
    })}
    <div class="mb-4 grid gap-1">
      <h3 class="text-lg font-semibold">{heading.title}</h3>
      {#if heading.intro}
        <p class="text-ink-light">{heading.intro}</p>
      {/if}
    </div>
    <ProjectSurveyPreview
      question={view.survey.questions.at(view.page)}
      page={view.page}
      {id}
      {dir}
      onadvance={advancePreview}
    />
  {:else if view?.kind === "remove"}
    <p id={`${id}-remove`} tabindex="-1" class="mt-4"
      >{scope === "activity"
        ? m.activity_survey_remove_confirm()
        : m.project_survey_remove_confirm()}</p
    >
  {/if}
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
      <Button
        variant="neutral"
        size="control"
        disabled={pending}
        onclick={requestClose}>{m.project_create_cancel()}</Button
      >
      <Button
        type="submit"
        id={`${id}-save`}
        form={`${id}-form`}
        {disabled}
        variant="solid"
        size="control"
        loading={pending}
        >{scope === "activity"
          ? m.authoring_done()
          : baseline?.editor.survey
            ? m.project_survey_save()
            : m.project_survey_create()}</Button
      >
    {:else if view?.kind === "preview"}
      {@const current = view}
      <ProjectSurveyNavigation
        page={current.page}
        total={current.survey.questions.length}
        form={`${id}-preview-form`}
        finishLabel={m.project_survey_finish_preview()}
        onprevious={() => {
          goToPage(current.page - 1);
        }}
      >
        {#if current.fromEditor}
          <Button variant="quiet" size="control" onclick={back}
            >{m.project_survey_back()}</Button
          >
        {/if}
      </ProjectSurveyNavigation>
    {:else if view?.kind === "remove"}
      <Button variant="neutral" size="control" disabled={pending} onclick={back}
        >{m.project_survey_back()}</Button
      >
      <Button
        variant="danger"
        size="control"
        loading={pending}
        onclick={() => submit("remove")}
        {disabled}>{m.survey_remove()}</Button
      >
    {:else if view?.kind === "review"}
      <Button
        id={`${id}-review-back`}
        variant="neutral"
        size="control"
        disabled={pending}
        onclick={back}>{m.project_survey_back()}</Button
      >
      <Button
        variant="solid"
        size="control"
        loading={pending}
        onclick={() => submit("review")}
        {disabled}>{m.project_survey_review_confirm_save()}</Button
      >
    {/if}
  {/snippet}
</EditorDialog>
