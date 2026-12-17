<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import {
    isProjectSurveyAnswerComplete,
    useSurveyChoiceDropdown,
  } from "$logic/agora/project-survey.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";

  import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
  import SurveyPrivacyHint from "./survey-privacy-hint.svelte";

  let {
    question,
    page,
    pageOffset = 0,
    id,
    dir,
    onadvance,
    pending = false,
    response,
    displays,
    translation,
  }: {
    question: ProjectSurveyQuestion | undefined;
    page: number;
    pageOffset?: number;
    id: string;
    dir: "ltr" | "rtl";
    onadvance: () => void;
    pending?: boolean;
    response?: { selected: string[]; select: (selection: string[]) => void };
    displays?: Record<string, "auto" | "list" | "dropdown">;
    translation?: Snippet;
  } = $props();

  const previewAnswers = $state<Partial<Record<string, string[]>>>({});
  const display = $derived((question && displays?.[question.id]) ?? "auto");
  const selected = $derived(
    response?.selected ??
      (question ? previewAnswers[question.id] : undefined) ??
      [],
  );
  const selectedIds = $derived(new Set(selected));
  const atMaximum = $derived(
    question?.multiple &&
      question.maxSelections !== undefined &&
      selected.length >= question.maxSelections,
  );
  const items = $derived(
    question?.options.map(({ id, label }) => ({
      value: id,
      label,
      disabled: atMaximum && !selectedIds.has(id),
    })) ?? [],
  );
  const selectionRule = $derived.by(() => {
    if (!question) return "";
    if (!question.multiple || question.maxSelections === 1)
      return question.required
        ? m.project_survey_choose_one()
        : m.project_survey_choose_up_to_one();
    if (!question.required && question.minSelections === 1)
      return m.project_survey_choose_max({
        max: formatExactAmount(
          question.maxSelections ?? question.options.length,
        ),
      });
    const min = formatExactAmount(question.minSelections);
    if (question.maxSelections !== undefined) {
      const max = formatExactAmount(question.maxSelections);
      if (question.minSelections === question.maxSelections)
        return m.project_survey_choose_exact({ count: min });
      return m.project_survey_choose_range({ min, max });
    }
    return question.minSelections > 1
      ? m.project_survey_choose_min({ min })
      : m.project_survey_choose_many();
  });
  const instruction = $derived(
    question?.multiple && !question.required && question.minSelections > 1
      ? m.project_survey_optional_bounds({ instruction: selectionRule })
      : selectionRule,
  );
  let attemptedQuestion = $state<string>();
  const complete = $derived(
    question !== undefined &&
      isProjectSurveyAnswerComplete({
        question,
        selectedOptionIds: selected,
      }),
  );
  const invalid = $derived(
    question !== undefined && attemptedQuestion === question.id && !complete,
  );
  const describedBy = $derived(`${id}-selection-hint`);
  function select(selection: string[]) {
    if (!question || pending) return;
    if (response) response.select(selection);
    else previewAnswers[question.id] = selection;
  }

  async function submit(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ) {
    event.preventDefault();
    if (!question || pending) return;
    if (complete) {
      attemptedQuestion = undefined;
      onadvance();
    } else {
      const { currentTarget: form } = event;
      const submittedQuestion = question;
      attemptedQuestion = submittedQuestion.id;
      await tick();
      if (form.isConnected && question === submittedQuestion)
        form
          .querySelector<HTMLElement>(
            '[role="combobox"]:enabled, [role="checkbox"]:enabled, input[type="radio"]:enabled',
          )
          ?.focus();
    }
  }
</script>

{#if question}
  {@const questionId = question.id}
  <form id={`${id}-preview-form`} novalidate onsubmit={submit}>
    <fieldset
      disabled={pending}
      class="grid min-w-0 gap-2"
      aria-describedby={describedBy}
    >
      <legend
        id={`${id}-page-${page}`}
        tabindex="-1"
        class="mb-1 text-base font-semibold wrap-anywhere"
      >
        {formatExactAmount(pageOffset + page + 1)}. {question.prompt}
        {#if question.required}
          <span class="text-red-darkest" aria-hidden="true">*</span>
          <span class="text-sm font-normal text-ink-light"
            >{m.gathering_format_required()}</span
          >
        {/if}
      </legend>
      {@render translation?.()}
      <div class="flex items-center gap-1 text-ink-light">
        {#if invalid}
          <p id={describedBy} role="alert" class="font-medium text-red-darkest">
            <span
              class="icon-[lucide--circle-alert] align-middle"
              aria-hidden="true"
            ></span>
            {instruction}
          </p>
        {:else}
          <p id={describedBy}>{instruction}</p>
        {/if}
        {#if question.isPublicAggregateSuppressionEnabled}
          <SurveyPrivacyHint />
        {/if}
      </div>
      {#if display === "dropdown" || (display === "auto" && useSurveyChoiceDropdown(question.options.length))}
        {#key questionId}
          {@const inputProps = {
            "aria-labelledby": `${id}-page-${page}`,
            "aria-describedby": describedBy,
            "aria-invalid": invalid || undefined,
            "aria-required": question.required,
          }}
          {#if question.multiple}
            <Combobox
              type="multiple"
              disabled={pending}
              {dir}
              {items}
              {inputProps}
              value={selected}
              placeholder={m.selector_search()}
              clearable={!question.required}
              onValueChange={select}
            />
          {:else}
            <Combobox
              type="single"
              disabled={pending}
              {dir}
              {items}
              {inputProps}
              value={selected.at(0)}
              placeholder={m.selector_search()}
              clearable={!question.required}
              onValueChange={(value: string | undefined) => {
                select(value === undefined ? [] : [value]);
              }}
            />
          {/if}
        {/key}
      {:else}
        {#each question.options as option (option.id)}
          {#if question.multiple}
            <div
              class="
                rounded-xl border border-sky-lighter px-4 text-ink-dark
                [&_label]:flex-1 [&_label]:cursor-pointer [&_label]:py-4
                [&_label]:wrap-anywhere
              "
            >
              <CheckboxField
                label={option.label}
                checked={selectedIds.has(option.id)}
                disabled={atMaximum && !selectedIds.has(option.id)}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? describedBy : undefined}
                onCheckedChange={(checked) => {
                  select(
                    checked
                      ? [...selected, option.id]
                      : selected.filter((id) => id !== option.id),
                  );
                }}
              />
            </div>
          {:else}
            <div
              class="
                [&_input]:order-first [&_input]:ms-0
                [&_label]:justify-center [&_label]:py-4 [&_label]:wrap-anywhere
              "
            >
              <SelectionCard
                compact
                mode="radio"
                name={`${id}-${question.id}`}
                value={option.id}
                checked={selectedIds.has(option.id)}
                onselect={(value: string) => {
                  select([value]);
                }}
                required={question.required}
                describedBy={invalid ? describedBy : undefined}
              >
                {#snippet heading()}{option.label}{/snippet}
              </SelectionCard>
            </div>
          {/if}
        {/each}
        {#if !question.multiple && !question.required && selected.length > 0}
          <Button
            variant="quiet"
            size="control"
            class="justify-self-start"
            disabled={pending}
            onclick={() => {
              select([]);
              document.getElementById(`${id}-page-${page}`)?.focus();
            }}>{m.selector_clear()}</Button
          >
        {/if}
      {/if}
    </fieldset>
  </form>
{/if}
