<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import type { SurveyImpact } from "../../../../../shared/src/surveyChoice.js";

  let {
    impact,
    scope,
    pending = false,
    disabled = false,
    oncancel,
    onconfirm,
  }: {
    impact: SurveyImpact | undefined;
    scope: "project" | "activity" | "gathering";
    pending?: boolean;
    disabled?: boolean;
    oncancel: () => void;
    onconfirm: () => void;
  } = $props();
  const backId = $props.id();
  const required = $derived(!!impact?.required.length);
  const optionalOnly = $derived(
    !required && !impact?.removed.length && !impact?.clearedWriteIns.length,
  );
</script>

{#snippet questions(items: readonly string[], prominent = false)}
  <ul
    class={[
      "min-w-0 list-disc wrap-anywhere",
      prominent
        ? `
          space-y-2 rounded-xl bg-sky-lightest py-3 ps-8 pe-3 font-medium
          text-ink-darkest
          marker:text-primary-dark
        `
        : `
          space-y-1 ps-5
          marker:text-ink-light
        `,
    ]}
  >
    {#each items as item, index (`${index}:${item}`)}
      <li><bdi>{item}</bdi></li>
    {/each}
  </ul>
{/snippet}

<Dialog
  internal={scope === "project" ? "decision" : true}
  viewGuard={{ needsDecision: () => pending, exit: oncancel }}
  headingRole="confirmation"
  dir={getTextDirection()}
  bind:open={
    () => !!impact,
    (next) => {
      if (!next && !pending) oncancel();
    }
  }
  closeDisabled={pending}
  closeLabel={m.workspace_dialog_close()}
  title={required
    ? m.survey_impact_title()
    : optionalOnly
      ? m.project_survey_review_confirm_title()
      : m.project_survey_retirement_confirm_title()}
  description={optionalOnly
    ? m.project_survey_review_confirm_description()
    : undefined}
  contentProps={{
    onOpenAutoFocus(event: Event) {
      const back = document.getElementById(backId);
      if (back) {
        event.preventDefault();
        back.focus({ preventScroll: true });
      }
    },
  }}
>
  {#if impact}
    <div class="grid min-w-0 gap-4 text-sm/5 wrap-anywhere">
      {#if impact.clearedWriteIns.length}
        <div
          class="
            grid min-w-0 gap-2 rounded-xl bg-red-lightest p-3 text-red-darkest
          "
        >
          <p class="font-semibold">{m.survey_impact_clear_write_ins()}</p>
          {@render questions(impact.clearedWriteIns)}
        </div>
      {/if}
      {#if required}
        <div class="grid min-w-0 gap-3">
          <p class="flex items-start gap-2.5 text-ink-darkest">
            <span
              aria-hidden="true"
              class="
                grid size-7 shrink-0 place-items-center rounded-full
                bg-yellow-lightest text-yellow-darkest
              "
            >
              <span class="icon-[lucide--triangle-alert] size-4"></span>
            </span>
            <span class="min-w-0 pt-1">
              {scope === "project"
                ? m.survey_impact_project()
                : scope === "gathering"
                  ? m.survey_impact_gathering()
                  : m.survey_impact_activity()}
            </span>
          </p>
          {@render questions(impact.required, true)}
          {#if scope !== "gathering"}
            <p class="text-ink-light">{m.survey_impact_restore()}</p>
          {/if}
        </div>
      {/if}
      {#if impact.optional.length}
        <div class="grid min-w-0 gap-2">
          {#if !optionalOnly}
            <p class="text-ink-light">
              {scope === "gathering"
                ? m.activity_survey_recheck()
                : m.survey_impact_optional()}
            </p>
          {/if}
          {@render questions(impact.optional)}
        </div>
      {/if}
      {#if impact.removed.length}
        <div class="grid min-w-0 gap-2">
          <p class="text-ink-light">{m.activity_survey_retiring()}</p>
          {@render questions(impact.removed)}
        </div>
      {/if}
    </div>
  {/if}
  {#snippet footer()}
    <div
      class="
        flex w-full flex-wrap justify-end gap-2
        max-sm:flex-col
        [&_button]:min-w-0 [&_button]:wrap-anywhere [&_button]:whitespace-normal
      "
    >
      <Button
        id={backId}
        variant="neutral"
        size="control"
        disabled={pending}
        onclick={oncancel}
      >
        {scope === "project"
          ? m.project_survey_back()
          : m.participant_activity_back()}
      </Button>
      <Button
        variant="solid"
        size="control"
        loading={pending}
        {disabled}
        onclick={onconfirm}
      >
        {required
          ? m.survey_impact_save()
          : optionalOnly
            ? m.project_survey_review_confirm_save()
            : m.project_survey_outer_save()}
      </Button>
    </div>
  {/snippet}
</Dialog>
