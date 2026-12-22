<script module lang="ts">
  import type { MappingReport } from "#lib/api/mapping-report.js";

  type ReportOption = MappingReport["analysisView"]["options"][number];
  type Mode = Extract<ReportOption, { groupCount: number | null }>;
  type ScoredOption = Extract<ReportOption, { scores: unknown }>;

  type GroupCountOption<Count> =
    | Mode
    | { view: Count; status: "unavailable" }
    | (Pick<ScoredOption, "status" | "scores"> & {
        view: Count;
        reason?: string;
      });
</script>

<script lang="ts" generics="Count extends ScoredOption['view'] | number">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";
  import SelectionOption from "$ui/shared/selection-option.svelte";

  type View = Mode["view"] | Count;

  let {
    options,
    selectedView,
    groupCount,
    groupCountUnavailable = false,
    onview,
  }: {
    options: readonly GroupCountOption<Count>[];
    selectedView: View;
    groupCount: number | undefined;
    groupCountUnavailable?: boolean;
    onview: (view: View) => void;
  } = $props();

  const metrics = [
    { key: "overall", label: m.polis_controls_overall },
    { key: "clarity", label: m.polis_controls_clarity },
    { key: "balance", label: m.polis_controls_balance },
  ] as const;
  const modes = $derived(options.filter((option) => "groupCount" in option));
  const fixed = $derived(options.filter((option) => !("groupCount" in option)));
  const scored = $derived(fixed.filter((option) => "scores" in option));
  const hasDiscouraged = $derived(
    scored.some((option) => option.status === "discouraged"),
  );
  const modeLabel = $derived(
    selectedView === "auto"
      ? m.polis_controls_auto()
      : selectedView === "facilitator_preference"
        ? m.polis_controls_facilitator()
        : groupCountUnavailable
          ? m.polis_controls_unavailable()
          : m.polis_controls_fixed(),
  );
  const effectiveCount = $derived(
    selectedView === "auto" || selectedView === "facilitator_preference"
      ? groupCount
      : Number(selectedView),
  );
  const triggerLabel = $derived(
    effectiveCount
      ? m.polis_controls_group_label({
          mode: modeLabel,
          count: formatExactAmount(effectiveCount),
        })
      : `${m.polis_controls_group_count()}: ${modeLabel}`,
  );
  let open = $state(false);
  let detailsOpen = $state(false);
  let trigger = $state.raw<HTMLElement | null>(null);
  let dialog = $state.raw<HTMLElement | null>(null);

  async function restoreChoiceFocus(focused: HTMLButtonElement) {
    await tick();
    if (
      !open ||
      !dialog?.contains(focused) ||
      !focused.disabled ||
      (document.activeElement !== document.body &&
        document.activeElement !== focused)
    )
      return;
    const target =
      dialog.querySelector<HTMLButtonElement>(
        '[data-selection-card]:enabled[aria-current="true"]',
      ) ??
      dialog.querySelector<HTMLButtonElement>(
        "[data-selection-card]:enabled",
      ) ??
      dialog.querySelector<HTMLButtonElement>("header button:enabled");
    target?.focus();
  }

  function preserveChoiceFocus() {
    if (!open || !options.some((option) => option.status === "unavailable"))
      return;
    const focused = dialog?.querySelector<HTMLButtonElement>(
      "[data-selection-card]:focus",
    );
    if (focused) void restoreChoiceFocus(focused);
  }
  $effect.pre(preserveChoiceFocus);

  function revealDetails(wrapper: HTMLDivElement) {
    const frame = requestAnimationFrame(() => {
      wrapper.scrollIntoView({ block: "start", inline: "nearest" });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }

  function groups(count: number) {
    return m.polis_controls_groups({ count: formatExactAmount(count) });
  }

  function choose(view: View) {
    open = false;
    if (view !== selectedView) onview(view);
  }
</script>

<Button
  variant="neutral"
  size="control"
  class="max-w-54 min-w-0"
  aria-label={triggerLabel}
  title={triggerLabel}
  aria-haspopup="dialog"
  aria-expanded={open}
  bind:ref={trigger}
  onclick={() => (open = true)}
>
  <span
    aria-hidden="true"
    class="icon-[lucide--layers] size-4 shrink-0 text-primary-dark"
  ></span>
  <span class="grid min-w-0 text-start wrap-anywhere whitespace-normal">
    <span class="text-sm/tight font-medium text-ink-dark">
      {effectiveCount ? groups(effectiveCount) : modeLabel}
    </span>
    {#if effectiveCount}
      <span class="text-xs/tight font-normal text-ink-base">{modeLabel}</span>
    {/if}
  </span>
  <span aria-hidden="true" class="icon-[lucide--chevron-down] size-4 shrink-0"
  ></span>
</Button>

{#snippet row(option: GroupCountOption<Count>, label: string)}
  {@const selected = selectedView === option.view}
  <li class="grid min-w-0">
    <SelectionCard
      mode="action"
      compact
      current={selected}
      disabled={option.status === "unavailable"}
      onclick={() => {
        choose(option.view);
      }}
    >
      {#snippet heading()}
        <span class="flex items-center gap-3">
          <SelectionOption {label} {selected}>
            <span
              class="
                flex flex-wrap items-center gap-x-2 gap-y-1 font-normal
                text-ink-base
              "
            >
              <span
                class="
                  flex min-w-0 grow basis-20 flex-wrap items-center gap-x-2
                  gap-y-1 font-medium text-ink-dark
                "
              >
                <span>{label}</span>
                {#if "scores" in option && option.status === "discouraged"}
                  <span
                    class="
                      rounded-full bg-yellow-lightest px-2 py-0.5 text-xs
                      text-yellow-darkest
                    "
                  >
                    {m.polis_controls_discouraged()}
                  </span>
                {/if}
              </span>
              <span class="ms-auto max-w-full text-end tabular-nums">
                {#if option.status === "unavailable"}
                  {m.polis_controls_unavailable()}
                {:else if "groupCount" in option}
                  {option.groupCount === null
                    ? m.polis_controls_auto()
                    : groups(option.groupCount)}
                {:else}
                  <bdi
                    >{m.polis_controls_overall_score({
                      score: formatExactAmount(option.scores.overall),
                      max: formatExactAmount(100),
                    })}</bdi
                  >
                {/if}
              </span>
            </span>
          </SelectionOption>
        </span>
      {/snippet}
    </SelectionCard>
  </li>
{/snippet}

<Dialog
  bind:open
  bind:contentRef={dialog}
  variant="participant-action"
  dir={getTextDirection()}
  title={m.polis_controls_group_count()}
  description={m.polis_controls_group_help()}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      detailsOpen = false;
      if (trigger?.isConnected) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
      }
    },
  }}
>
  <ul class="grid gap-1.5">
    {#each modes as mode (mode.view)}
      {@render row(
        mode,
        mode.view === "auto"
          ? m.polis_controls_auto_highest()
          : m.polis_controls_facilitator(),
      )}
    {/each}
  </ul>
  {#if fixed.length}
    <h3
      class="
        mt-3 mb-1 flex flex-wrap items-baseline gap-x-2 border-t
        border-sky-lighter ps-4 pe-12 pt-3 font-medium wrap-anywhere
      "
    >
      <span>{m.polis_controls_fixed()}</span>
      <span class="ms-auto text-end">{m.polis_controls_score()}</span>
    </h3>
    <ul class="grid gap-1.5">
      {#each fixed as option (option.view)}
        {@render row(option, groups(Number(option.view)))}
      {/each}
    </ul>
  {/if}
  {#if scored.length}
    {#snippet scoreDetails()}
      <table
        class="
          w-full table-fixed text-center text-sm wrap-anywhere text-ink-base
          tabular-nums
        "
      >
        <caption class="sr-only">{m.polis_controls_score_caption()}</caption>
        <thead class="hyphens-auto">
          <tr class="border-b border-sky-base">
            <th scope="col" class="py-1 text-start"
              >{m.polis_analysis_groups()}</th
            >
            {#each metrics as metric (metric.key)}
              <th scope="col">{metric.label()}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each scored as option (option.view)}
            <tr class="border-b border-sky-lighter">
              <th scope="row" class="py-1 text-start"
                >{formatExactAmount(Number(option.view))}</th
              >
              {#each metrics as metric (metric.key)}
                {@const score = option.scores[metric.key]}
                <td>{score === null ? "—" : formatExactAmount(score)}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="mt-3 text-ink-base">{m.polis_controls_score_help()}</p>
      {#if hasDiscouraged}
        <p class="mt-2 text-ink-base">{m.polis_controls_discouraged_help()}</p>
      {/if}
      {#each scored as option (option.view)}
        {#if option.reason}
          <p class="mt-2 wrap-anywhere text-ink-base">
            <span class="block font-medium text-ink-dark"
              >{groups(Number(option.view))}</span
            >
            <bdi>{option.reason}</bdi>
          </p>
        {/if}
      {/each}
      <p class="mt-2 text-ink-base">{m.polis_controls_view_help()}</p>
    {/snippet}
    <div class="scroll-mt-1" {@attach detailsOpen ? revealDetails : undefined}>
      <Disclosure
        label={m.polis_controls_score_details()}
        bind:open={detailsOpen}
        children={scoreDetails}
      />
    </div>
  {/if}
</Dialog>
