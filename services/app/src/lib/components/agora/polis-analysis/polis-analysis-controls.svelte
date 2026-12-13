<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type {
    PolisAnalysisCheckpoint,
    PolisGroupCandidate,
    PolisGroupCountView,
  } from "$logic/agora/polis-analysis.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";

  import CheckpointTimeline from "../checkpoint-timeline.svelte";

  let {
    checkpoints,
    selectedCheckpoint,
    facilitatorGroupCount,
    candidates,
    groupCount,
    groupCountView,
    closed,
    oncheckpoint,
    onview,
  }: {
    checkpoints: readonly PolisAnalysisCheckpoint[];
    selectedCheckpoint: PolisAnalysisCheckpoint | undefined;
    facilitatorGroupCount: number | undefined;
    candidates: readonly PolisGroupCandidate[];
    groupCount: number;
    groupCountView: PolisGroupCountView;
    closed: boolean;
    oncheckpoint: (checkpoint: PolisAnalysisCheckpoint | undefined) => void;
    onview: (view: PolisGroupCountView) => void;
  } = $props();

  const uid = $props.id();
  let pickerOpen = $state(false);
  let trigger = $state.raw<HTMLElement | null>(null);
  const modes = [
    {
      value: "facilitator_preference",
      label: m.polis_controls_facilitator,
      icon: "icon-[lucide--bookmark]",
    },
    {
      value: "auto",
      label: m.polis_controls_auto,
      icon: "icon-[lucide--sparkles]",
    },
  ] as const;
  const metrics = [
    { key: "overall", label: m.polis_controls_overall },
    { key: "clarity", label: m.polis_controls_clarity },
    { key: "balance", label: m.polis_controls_balance },
  ] as const;
  const modeLabel = $derived(
    modes.find((mode) => mode.value === groupCountView)?.label() ??
      m.polis_controls_fixed(),
  );
  const triggerLabel = $derived(
    m.polis_controls_group_label({
      mode: modeLabel,
      count: formatExactAmount(groupCount),
    }),
  );
  const best = $derived(candidates[0]);
  const facilitatorDescription = $derived(
    facilitatorGroupCount === undefined
      ? m.polis_controls_auto()
      : m.polis_controls_facilitator_help({
          count: formatExactAmount(facilitatorGroupCount),
        }),
  );
  const optionClass =
    "grid min-h-11 min-w-0 cursor-pointer content-center gap-0.5 rounded-lg border border-sky-base bg-sky-white px-3 py-2 text-start hover:border-primary-light focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-base aria-pressed:border-primary-base aria-pressed:bg-primary-lightest";
  function choose(view: PolisGroupCountView) {
    onview(view);
    pickerOpen = false;
  }
</script>

<div
  class="
    grid min-w-0 flex-[1_1_24rem] items-start gap-2
    @min-[34rem]/report:grid-cols-[minmax(0,1fr)_auto]
  "
>
  {#if best}
    <div
      class="
        justify-self-end
        @min-[34rem]/report:col-start-2 @min-[34rem]/report:row-start-1
      "
    >
      <Button
        variant="neutral"
        size="control"
        class="max-w-54 gap-2 whitespace-normal"
        aria-label={triggerLabel}
        title={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={pickerOpen}
        bind:ref={trigger}
        onclick={() => (pickerOpen = true)}
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--layers] size-4 text-primary-dark"
        ></span>
        <span class="grid text-start">
          <span class="text-sm/tight font-semibold"
            >{m.polis_controls_groups({
              count: formatExactAmount(groupCount),
            })}</span
          >
          <span class="text-xs/tight font-normal text-ink-base"
            >{modeLabel}</span
          >
        </span>
        <span aria-hidden="true" class="icon-[lucide--chevron-down] size-4"
        ></span>
      </Button>
    </div>
  {/if}
  <div
    class="
      min-w-0
      @min-[34rem]/report:col-start-1 @min-[34rem]/report:row-start-1
    "
  >
    <CheckpointTimeline
      {checkpoints}
      {selectedCheckpoint}
      {closed}
      {oncheckpoint}
    />
  </div>
</div>

<Dialog
  bind:open={pickerOpen}
  title={m.polis_controls_group_count()}
  description={m.polis_controls_group_help()}
  variant="help"
  headingRole="compact"
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      if (trigger?.isConnected) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
      }
    },
  }}
>
  <div class="grid min-w-0 gap-3">
    {#if best}
      <div class="flex flex-wrap gap-1.5">
        {#each modes as mode (mode.value)}
          <Button
            variant="unstyled"
            class={[optionClass, "grow basis-48"]}
            aria-label={mode.label()}
            aria-describedby={`${uid}-${mode.value}`}
            aria-pressed={groupCountView === mode.value}
            onclick={() => {
              choose(mode.value);
            }}
          >
            <span class="flex items-center gap-1.5 text-sm font-semibold">
              <span
                aria-hidden="true"
                class={[mode.icon, "size-4 shrink-0 text-primary-dark"]}
              ></span>
              {mode.label()}
              {#if groupCountView === mode.value}<span
                  aria-hidden="true"
                  class="
                    ms-auto icon-[lucide--check] size-4 shrink-0
                    text-primary-dark
                  "
                ></span>{/if}
            </span>
            <span
              id={`${uid}-${mode.value}`}
              class="text-xs/normal text-ink-base"
            >
              {mode.value === "auto"
                ? m.polis_controls_auto_help({
                    count: formatExactAmount(best.count),
                  })
                : facilitatorDescription}
            </span>
          </Button>
        {/each}
      </div>
      <section class="grid gap-1.5">
        <h3 class="text-sm font-semibold">{m.polis_controls_fixed()}</h3>
        {#each candidates as candidate (candidate.count)}
          {@const label = m.polis_controls_groups({
            count: formatExactAmount(candidate.count),
          })}
          {@const recommended = candidate.count === best.count}
          <Button
            variant="unstyled"
            class={optionClass}
            aria-label={label}
            aria-describedby={`${uid}-details-${candidate.count} ${uid}-score-${candidate.count}`}
            aria-pressed={groupCountView === candidate.count}
            onclick={() => {
              choose(candidate.count);
            }}
          >
            <span class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span
                class="inline-flex items-center gap-1 text-sm font-semibold"
              >
                {label}
                {#if groupCountView === candidate.count}<span
                    aria-hidden="true"
                    class="
                      icon-[lucide--check] size-4 shrink-0 text-primary-dark
                    "
                  ></span>{/if}
              </span>
              {#if recommended}
                <span
                  class="
                    rounded-full bg-green-lightest px-1.5 py-0.5 text-xs
                    font-semibold text-green-darkest
                  ">{m.polis_controls_recommended()}</span
                >
              {/if}
              <span
                id={`${uid}-score-${candidate.count}`}
                class="
                  ms-auto text-xs whitespace-nowrap text-ink-base tabular-nums
                "
              >
                {m.polis_controls_overall_score({
                  score: formatExactAmount(candidate.overall),
                })}
              </span>
            </span>
            <span
              id={`${uid}-details-${candidate.count}`}
              class="text-xs/normal text-ink-base"
            >
              {#if recommended}<span class="sr-only"
                  >{m.polis_controls_recommended()}.
                </span>{/if}{candidate.reason}
            </span>
          </Button>
        {/each}
      </section>
      <Disclosure contextualTopic={m.polis_controls_group_count()}>
        <p class="text-sm text-ink-base">{m.polis_controls_view_help()}</p>
        <h3 class="mt-3 text-sm font-semibold">
          {m.polis_controls_score_details()}
        </h3>
        <table
          class="
            w-full table-fixed text-center text-xs wrap-anywhere text-ink-base
            tabular-nums
          "
        >
          <caption class="sr-only">{m.polis_controls_score_caption()}</caption>
          <thead>
            <tr class="border-b border-sky-base">
              <th scope="col" class="py-1 text-start"
                >{m.polis_analysis_groups()}</th
              >
              {#each metrics as metric (metric.key)}<th scope="col"
                  >{metric.label()}</th
                >{/each}
            </tr>
          </thead>
          <tbody>
            {#each candidates as candidate (candidate.count)}
              <tr class="border-b border-sky-lighter">
                <th scope="row" class="py-1 text-start"
                  >{formatExactAmount(candidate.count)}</th
                >
                {#each metrics as metric (metric.key)}<td
                    >{formatExactAmount(candidate[metric.key])}</td
                  >{/each}
              </tr>
            {/each}
          </tbody>
        </table>
        <p class="mt-2 text-xs/relaxed text-ink-base"
          >{m.polis_controls_score_help()}</p
        >
      </Disclosure>
    {/if}
  </div>
</Dialog>
