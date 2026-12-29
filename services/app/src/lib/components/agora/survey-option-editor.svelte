<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";

  import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
  import { MAX_LENGTH_SURVEY_OPTION } from "../../../../../shared/src/shared.js";
  import SurveyMeaningChangeField from "./survey-meaning-change-field.svelte";

  type SurveyOption = ProjectSurveyQuestion["options"][number];

  let {
    option = $bindable(),
    confirmedOption,
    optionId,
    index,
    multiple,
    disabled,
    error,
    onpaste,
    onremove,
    orderControls,
  }: {
    option: SurveyOption;
    confirmedOption: SurveyOption | undefined;
    optionId: string;
    index: number;
    multiple: boolean;
    disabled: boolean;
    error: string | undefined;
    onpaste: (event: ClipboardEvent) => void;
    onremove?: () => void;
    orderControls?: Snippet;
  } = $props();

  const number = $derived(formatExactAmount(index + 1));
  const optionName = $derived(m.project_survey_option({ number }));
  const clearWarningId = $derived(
    confirmedOption?.allowsText && !option.allowsText
      ? `${optionId}-clear-warning`
      : undefined,
  );

  function updateLabel(label: string) {
    option.label = label;
    if (label.trim() === confirmedOption?.label.trim())
      delete option.textChangeIsSemantic;
  }

  function toggleText() {
    if (option.allowsText && confirmedOption?.allowsText === undefined)
      delete option.allowsText;
    else option.allowsText = !option.allowsText;
  }
</script>

<div class="grid min-w-0 grid-cols-1 gap-1 text-sm">
  <div class="flex flex-wrap items-center justify-end gap-1">
    <div class="flex min-w-0 grow basis-64 items-center gap-1">
      <div class="relative min-w-0 flex-1">
        <Field
          label={optionName}
          hideLabel
          placeholder={optionName}
          bind:value={() => option.label, updateLabel}
          inputProps={{
            id: optionId,
            "aria-invalid": error ? true : undefined,
            "aria-describedby": error ? `${optionId}-error` : undefined,
            class: onremove ? "min-w-0 ps-10 pe-12" : "min-w-0 ps-10",
            maxlength: MAX_LENGTH_SURVEY_OPTION,
            onpaste,
            disabled,
            required: true,
          }}
        />
        <span
          aria-hidden="true"
          class={[
            `
              pointer-events-none absolute inset-s-3 top-1/2 size-5
              -translate-y-1/2 border border-sky-base
            `,
            multiple ? "rounded-sm" : "rounded-full",
          ]}
        ></span>
        {#if onremove}
          <Button
            variant="quiet"
            size="icon"
            class="absolute inset-e-1 top-1/2 size-11 -translate-y-1/2"
            aria-label={m.project_survey_remove_option({ number })}
            {disabled}
            onclick={onremove}
          >
            <span class="icon-[lucide--trash-2] size-4" aria-hidden="true"
            ></span>
          </Button>
        {/if}
      </div>
      <Button
        variant={option.allowsText ? "tinted-outline" : "quiet"}
        size="icon"
        class="size-11"
        role="checkbox"
        aria-checked={option.allowsText ?? false}
        tabindex={0}
        title={m.survey_allow_option_text()}
        aria-label={`${m.survey_allow_option_text()} · ${optionName}`}
        aria-describedby={clearWarningId}
        {disabled}
        onclick={toggleText}
      >
        <span class="icon-[lucide--text-cursor-input] size-5" aria-hidden="true"
        ></span>
      </Button>
    </div>
    {@render orderControls?.()}
  </div>
  {#if error}
    <p id={`${optionId}-error`} class="text-red-darkest">{error}</p>
  {/if}
  {#if option.allowsText}
    <p class="text-ink-light">{m.survey_allow_option_text()}</p>
  {/if}
  {#if clearWarningId}
    <p id={clearWarningId} role="status" class="text-red-darkest">
      {m.survey_option_text_clear_warning()}
    </p>
  {/if}
  {#if confirmedOption && option.label.trim() !== confirmedOption.label.trim()}
    <SurveyMeaningChangeField
      label={m.survey_invalidate_option()}
      hint={m.survey_invalidate_option_hint()}
      {disabled}
      bind:textChangeIsSemantic={option.textChangeIsSemantic}
    />
  {/if}
</div>
