<script lang="ts">
  import type { Snippet } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import {
    type ParticipantSurveyAnswer,
    surveyAnswerIssue,
    surveyOptionText,
    surveyOptionTextLimit,
    validSurveyOptionText,
  } from "$logic/agora/participant-survey-answer.js";
  import { useSurveyChoiceDropdown } from "$logic/agora/project-survey.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import { surveyAnswerEditor } from "$state/agora/survey-answer-editor.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import Field from "$ui/shared/field.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";

  import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
  import type { ChoiceDisplays } from "./activity-survey-config.js";
  import SurveyGeographyAnswer from "./survey-geography-answer.svelte";
  import SurveyPrivacyHint from "./survey-privacy-hint.svelte";

  let {
    question,
    page,
    id,
    dir,
    onadvance,
    onprompt,
    pending = false,
    response,
    displays,
    translation,
    disclosure,
    privacyDisclosure,
  }: {
    question: ProjectSurveyQuestion | undefined;
    page: number;
    id: string;
    dir: "ltr" | "rtl";
    onadvance: () => void;
    onprompt?: (value: { id: string; prompt: string }) => void;
    pending?: boolean;
    response?: ReturnType<typeof surveyAnswerEditor>;
    displays?: ChoiceDisplays;
    translation?: Snippet;
    disclosure?: Snippet;
    privacyDisclosure?: Snippet;
  } = $props();

  function publishPrompt() {
    if (question) onprompt?.({ id: question.id, prompt: question.prompt });
  }

  const previewAnswers = new SvelteMap<string, ParticipantSurveyAnswer>();
  const editor = $derived.by(() => {
    if (response || !question) return response;
    const { id } = question;
    return surveyAnswerEditor({
      question,
      read: () =>
        previewAnswers.get(id) ?? { selected: [], optionTextValues: {} },
      write: (answer) => previewAnswers.set(id, answer),
    });
  });
  const usesDropdown = $derived.by(() => {
    if (!question) return false;
    if (question.geography) return true;
    const display = displays?.[question.id] ?? "auto";
    return (
      display === "dropdown" ||
      (display === "auto" && useSurveyChoiceDropdown(question.options.length))
    );
  });
  const selected = $derived(editor?.selected ?? []);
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
  const issue = $derived(
    question && editor
      ? surveyAnswerIssue({ question, answer: editor })
      : undefined,
  );
  const describedBy = $derived(`${id}-selection-hint`);
  let dropdownInput = $state<HTMLInputElement | null>(null);
  let openInputId = $state<string>();
  let clippedLabel = $state<string>();

  function observeClipping(label: string) {
    const input = dropdownInput;
    if (!input || input.id === openInputId) return;

    const observer = new ResizeObserver(() => {
      clippedLabel = input.scrollWidth > input.clientWidth ? label : undefined;
    });
    observer.observe(input);
    return () => {
      observer.disconnect();
    };
  }

  function select(selection: string[]) {
    if (!question || pending) return;
    editor?.select(selection);
  }

  export function canAdvance() {
    return !!question && !!editor && !pending && issue === undefined;
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (canAdvance()) onadvance();
  }
</script>

{#snippet optionText(option: ProjectSurveyQuestion["options"][number])}
  {#if option.allowsText}
    {@const isSelected = selectedIds.has(option.id)}
    {@const singleDropdown = usesDropdown && !question?.multiple}
    <div
      {@attach isSelected &&
        singleDropdown &&
        (() => observeClipping(option.label))}
      aria-live="polite"
      aria-relevant="additions"
      class={[
        `
          mt-1 mb-2 min-w-0 wrap-anywhere [--field-radius:var(--radius-xl)]
          [--field-textarea-min-height:4rem]
          empty:sr-only
        `,
        !usesDropdown && "ms-4",
      ]}
    >
      {#if isSelected && editor}
        {@const text =
          surveyOptionText({
            id: option.id,
            values: editor.optionTextValues,
          }) ?? ""}
        {@const showOption =
          (usesDropdown && selected.length > 1) ||
          (singleDropdown && clippedLabel === option.label)}
        {@const label = showOption
          ? m.survey_option_text({ option: option.label })
          : m.survey_option_specify()}
        <Field
          multiline
          {label}
          labelSize="sm"
          textareaProps={{
            "aria-label": showOption ? undefined : `${label} – ${option.label}`,
            autocomplete: "off",
            dir: "auto",
            rows: 2,
            maxlength: surveyOptionTextLimit,
          }}
          bind:value={
            () => text,
            (value: string) => {
              if (!pending) editor.setOptionText({ id: option.id, value });
            }
          }
          error={validSurveyOptionText(text)
            ? undefined
            : m.survey_text_invalid()}
        >
          {#snippet footerAction()}
            <small
              class="ms-auto text-xs text-ink-light tabular-nums"
              aria-live="off"
            >
              <bdi dir="ltr"
                >{formatCharacterCount({
                  count: text.length,
                  limit: surveyOptionTextLimit,
                })}</bdi
              >
            </small>
          {/snippet}
        </Field>
      {/if}
    </div>
  {/if}
{/snippet}

{#if question}
  {@const questionId = question.id}
  <form
    id={`${id}-preview-form`}
    novalidate
    onsubmit={submit}
    {@attach publishPrompt}
  >
    <fieldset
      disabled={pending}
      class="grid min-w-0 gap-1.5"
      aria-labelledby={response ? `${id}-page-${page}` : undefined}
      aria-describedby={describedBy}
    >
      {#if !response}
        <legend
          id={`${id}-page-${page}`}
          aria-describedby={disclosure ? `${id}-disclosure` : undefined}
          tabindex="-1"
          class="mb-1 text-base font-semibold wrap-anywhere"
        >
          {formatExactAmount(page + 1)}. <bdi>{question.prompt}</bdi>
          {#if question.required}
            <span class="text-red-darkest" aria-hidden="true">*</span>
            <span class="sr-only">{m.gathering_format_required()}</span>
          {/if}
        </legend>
      {/if}
      {@render translation?.()}
      <div class="flex items-center gap-1 text-ink-light">
        <p id={describedBy}>{instruction}</p>
        {#if question.isPublicAggregateSuppressionEnabled || privacyDisclosure}
          <SurveyPrivacyHint
            showAggregatePrivacy={question.isPublicAggregateSuppressionEnabled}
            {privacyDisclosure}
          />
        {/if}
      </div>
      {#if disclosure}
        <div id={`${id}-disclosure`} class="mb-2 min-w-0">
          {@render disclosure()}
        </div>
      {/if}
      {#if usesDropdown}
        {#key questionId}
          {@const inputProps = {
            "aria-labelledby": `${id}-page-${page}`,
            "aria-describedby": describedBy,
            "aria-required": question.required,
          }}
          {#if question.geography?.resolved}
            <SurveyGeographyAnswer
              geography={question.geography}
              value={selected.at(0)}
              savedLabel={editor?.geographicLabel ??
                question.options.find((item) => item.id === selected.at(0))
                  ?.label}
              {dir}
              {inputProps}
              disabled={pending}
              onselect={(
                option: { value: string; label: string } | undefined,
              ) => {
                if (!pending) editor?.selectGeography(option);
              }}
            />
          {:else if question.multiple && !question.geography}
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
              pinLast={question.geography?.outside}
              bind:inputRef={dropdownInput}
              onOpenChange={(open) => {
                openInputId = open ? dropdownInput?.id : undefined;
              }}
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
        {#each question.options as option (`${questionId}-${option.id}`)}
          {@render optionText(option)}
        {/each}
      {:else}
        {#each question.options as option (`${questionId}-${option.id}`)}
          {#if question.multiple}
            <div
              class="
                rounded-xl border border-sky-lighter px-4 text-ink-dark
                [&_label]:cursor-pointer [&_label]:py-3 [&_label]:text-sm
                [&_label]:wrap-anywhere
                md:[&>div]:min-h-11
              "
            >
              <CheckboxField
                label={option.label}
                labelDir="auto"
                checked={selectedIds.has(option.id)}
                disabled={pending || (atMaximum && !selectedIds.has(option.id))}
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
                [&_label]:justify-center [&_label]:wrap-anywhere
                max-md:[&_label]:min-h-12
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
              >
                {#snippet heading()}<bdi>{option.label}</bdi>{/snippet}
              </SelectionCard>
            </div>
          {/if}
          {@render optionText(option)}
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
