<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { SurveyObservation } from "$logic/agora/survey-observations.js";
  import { formatExactAmount as fmt } from "$logic/shared/format-amount.js";
  import { revealResult } from "$ui/agora/analysis-motion.js";

  import type {
    SurveyQuestionLabels,
    SurveyQuestionReading,
  } from "./view-types.js";

  let {
    results,
    scopeLabel,
    scope = "activity",
    reading,
    compact = false,
  }: {
    results: readonly SurveyObservation[];
    scopeLabel: string;
    scope?: "project" | "activity";
    reading?: SurveyQuestionReading;
    compact?: boolean;
  } = $props();
  const previewLimit = 3;
  const omitsQuestions = $derived(compact && results.length > previewLimit);
  const displayedResults = $derived(
    omitsQuestions ? results.slice(0, previewLimit) : results,
  );
  let clipped = $state(false);
  function observePreview(clip: HTMLElement) {
    const measure = () => {
      clipped = clip.scrollHeight - clip.clientHeight > 1;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(clip);
    // At the cap the clip itself won't resize when rows rewrap or fonts load.
    if (clip.firstElementChild) observer.observe(clip.firstElementChild);
    measure();
    return () => {
      observer.disconnect();
    };
  }
</script>

{#snippet questions()}
  <div
    class="
      grid min-w-0 gap-x-8 gap-y-5 text-sm
      @min-[34rem]/report:gap-y-7 @min-[34rem]/report:text-base
      @min-[44rem]/report:grid-cols-2
    "
  >
    {#each displayedResults as result (result.id)}
      <article class="min-w-0">
        {#snippet body(labels?: SurveyQuestionLabels, control?: Snippet)}
          <h3
            class="
              text-base font-semibold wrap-anywhere
              @min-[34rem]/report:text-lg
            "
            dir="auto">{labels?.prompt ?? result.title}</h3
          >
          {@render control?.()}
          {#if result.kind === "available"}
            {@const empty =
              (result.total === undefined || result.total === 0) &&
              result.answers.length > 0 &&
              result.answers.every(
                ({ count, percent }) => count === 0 && percent === undefined,
              )}
            {@const total = result.total ?? (empty ? 0 : undefined)}
            {#if total !== undefined}
              <p class="mt-1 text-sm wrap-anywhere text-ink-base">
                {m.polis_analysis_answers({
                  count: fmt(total),
                  group: scopeLabel,
                })}
              </p>
            {/if}
            <dl
              class="
                mt-2 grid gap-2
                @min-[34rem]/report:mt-3 @min-[34rem]/report:gap-3
              "
            >
              {#each result.answers as answer, i (answer.id ?? `${i}:${answer.label}`)}
                <div
                  class="
                    grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3
                    gap-y-1
                    @min-[34rem]/report:gap-y-1.5
                  "
                >
                  <dt class="wrap-anywhere" dir="auto"
                    >{(answer.id && labels?.options.get(answer.id)) ??
                      answer.label}</dt
                  >
                  <dd class="contents">
                    <span class="font-medium whitespace-nowrap tabular-nums"
                      >{#if answer.count !== undefined && answer.percent !== undefined}
                        {fmt(answer.count)} · {fmt(answer.percent)}%
                      {:else if answer.count !== undefined}
                        {fmt(answer.count)}
                      {:else if answer.percent !== undefined}
                        {fmt(answer.percent)}%
                      {:else}
                        <span aria-hidden="true">—</span>
                        <span class="sr-only"
                          >{m.polis_analysis_no_observations()}</span
                        >
                      {/if}</span
                    >
                    {#if empty || answer.percent !== undefined}
                      <span
                        class="
                          col-span-2 h-1.5 overflow-hidden rounded-full
                          bg-sky-lighter
                        "
                        aria-hidden="true"
                      >
                        <span
                          class="
                            block h-full w-(--share) rounded-full
                            bg-primary-base analysis-bar
                          "
                          style:--share={`${answer.percent ?? 0}%`}
                        ></span>
                      </span>
                    {/if}
                  </dd>
                </div>
              {/each}
            </dl>
          {:else if result.kind === "suppressed"}
            <p class="mt-2 text-ink-base"
              >{m.participant_activity_survey_suppressed()}</p
            >
          {:else}<p class="mt-2 text-ink-base"
              >{m.polis_analysis_no_observations()}</p
            >{/if}
        {/snippet}
        {#if reading}
          {@render reading(result.id, scope, body)}
        {:else}
          {@render body()}
        {/if}
      </article>
    {/each}
  </div>
{/snippet}

{#if results.length}
  <div
    in:revealResult|global
    class="
      relative mt-3
      @min-[34rem]/report:mt-4
    "
  >
    {#if compact}
      <div
        class={reading
          ? "max-h-88 overflow-y-auto"
          : "max-h-88 overflow-hidden"}
        {@attach omitsQuestions || reading ? undefined : observePreview}
      >
        {@render questions()}
      </div>
      {#if !reading && (omitsQuestions || clipped)}
        <div
          aria-hidden="true"
          data-survey-fade
          class="
            pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-linear-to-b
            from-transparent
            to-(--app-shell-content-background,var(--sky-off-white))
          "
        ></div>
      {/if}
    {:else}
      {@render questions()}
    {/if}
  </div>
{:else}
  <p class="text-base text-ink-base">{m.polis_analysis_no_survey()}</p>
{/if}
