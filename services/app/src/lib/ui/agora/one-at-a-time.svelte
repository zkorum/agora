<script lang="ts" generics="Item extends { id: string; title?: string }">
  import { type Snippet, tick } from "svelte";
  import { prefersReducedMotion } from "svelte/motion";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import ProgressBar from "$ui/shared/progress-bar.svelte";

  import type { RankingMode } from "../../../../../shared/src/types/zod.js";
  import type { ParticipationCompletion } from "./view-types.js";

  let {
    statements,
    statementLabel,
    card,
    requestedPosition = $bindable(0),
    mappingProgress,
    comparison,
    paused = false,
    liveEnd,
  }: {
    statements: readonly Item[];
    statementLabel?: (item: Item) => string;
    card: Snippet<[Item, (ready?: boolean) => void, () => boolean]>;
    requestedPosition?: number;
    mappingProgress?: { votedCount: number; totalCount: number };
    comparison?: {
      method: RankingMode;
      prompt: string;
      instruction?: string;
      progressPercent: number;
      completion: ParticipationCompletion;
      forwardDisabled: boolean;
      backwardDisabled?: boolean;
      advanceMs?: number;
      beforeNext?: (turn: Turn) => boolean;
      help?: Snippet;
    };
    paused?: boolean;
    liveEnd?: Snippet;
  } = $props();
  const pairwise = $derived(comparison?.method === "pairwise");
  const prompt = $derived(comparison?.prompt ?? m.mapping_preview_respond());
  const position = $derived(
    Math.max(0, Math.min(requestedPosition, statements.length)),
  );
  const current = $derived(
    position < statements.length ? statements[position] : undefined,
  );
  const nextDisabled = $derived(!current || comparison?.forwardDisabled);
  const percentFormat = $derived(
    new Intl.NumberFormat(getLocale(), { style: "percent" }),
  );
  const progress = $derived.by(() => {
    if (comparison)
      return {
        max: 100,
        value: comparison.progressPercent,
        label: m.participant_comparison_progress(),
        valueText: percentFormat.format(comparison.progressPercent / 100),
      };
    if (!mappingProgress || mappingProgress.totalCount <= 0) return undefined;
    const { votedCount, totalCount } = mappingProgress;
    const voted = formatExactAmount(votedCount);
    const total = formatExactAmount(totalCount);
    return {
      max: totalCount,
      value: votedCount,
      label: m.polis_filter_my_votes_help(),
      valueText: m.mapping_voting_progress({ voted, total }),
      counts: `${voted}/${total}`,
    };
  });
  const instructionId = $props.id();
  const advanceDelayMs = $derived(comparison?.advanceMs ?? 850);
  let countdown = $state.raw<{
    timer: number;
    startedAt: number;
    cardId: string;
  }>();
  interface Turn {
    destination: number;
    automatic: boolean;
  }
  let pending: Turn | undefined;
  let frame: HTMLDivElement | undefined;
  let previousButton = $state.raw<HTMLElement | null>(null);
  let nextButton = $state.raw<HTMLElement | null>(null);
  let completionButton = $state.raw<HTMLElement | null>(null);
  let generation = 0;
  let animations: Animation[] = [];

  function cancelAnimations() {
    for (const animation of animations) animation.cancel();
    animations = [];
  }

  function cancelAdvance() {
    generation++;
    clearTimeout(countdown?.timer);
    countdown = undefined;
    pending = undefined;
    cancelAnimations();
  }

  function attachFrame(element: HTMLDivElement) {
    frame = element;
    return () => {
      cancelAdvance();
      frame = undefined;
    };
  }

  function fillCountdown(element: HTMLSpanElement) {
    if (!countdown || prefersReducedMotion.current) return;
    const fill = element.animate(
      [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
      {
        duration: advanceDelayMs,
        // Resume at the timer's progress if motion is enabled mid-countdown.
        delay: countdown.startedAt - performance.now(),
      },
    );
    return () => {
      fill.cancel();
    };
  }

  function advanceAfterVote(ready = true) {
    cancelAdvance();
    if (!ready || paused || !current) return;
    const startedAt = performance.now();
    const statementId = current.id;
    const timer = window.setTimeout(() => {
      finishCountdown(statementId);
    }, advanceDelayMs);
    countdown = { timer, startedAt, cardId: statementId };
  }

  // Read at activation time: the current card can still be corrected during
  // its exit animation, until swap actually moves to the next card.
  function isAdvancing() {
    return (
      !paused &&
      (countdown
        ? countdown.cardId === current?.id
        : pending?.automatic === true)
    );
  }

  function finishCountdown(statementId: string) {
    if (!paused && frame && canPresent(frame) && current?.id === statementId)
      navigate({ destination: position + 1, automatic: true });
    else cancelAdvance();
  }

  function canPresent(node: HTMLElement) {
    return !document.hidden && node.getClientRects().length > 0;
  }

  export function focusCard() {
    frame?.focus({ preventScroll: true });
  }

  export function advanceSaved() {
    if (!paused && !nextDisabled)
      navigate({ destination: position + 1, automatic: true });
  }

  function navigate(turnRequest: Turn) {
    const { destination } = turnRequest;
    if (
      destination > position &&
      comparison?.beforeNext &&
      !comparison.beforeNext(turnRequest)
    ) {
      cancelAdvance();
      return;
    }
    // A manual Next during the automatic exit is the same page turn.
    // An opposite navigation or a new choice can still supersede it.
    if (pending?.destination === destination) {
      if (!turnRequest.automatic) pending = turnRequest;
      return;
    }
    cancelAdvance();
    const node = frame;
    if (!node || destination < 0 || destination > statements.length) return;
    const turn = generation;
    const source = current?.id;
    async function swap(animation?: { fromHeight: number; offset: number }) {
      if (turn !== generation || !node) return;
      if (
        (animation && paused) ||
        !canPresent(node) ||
        current?.id !== source ||
        (destination > position && comparison?.forwardDisabled) ||
        (destination < position && comparison?.backwardDisabled) ||
        destination > statements.length
      ) {
        cancelAdvance();
        return;
      }
      requestedPosition = destination;
      pending = undefined;
      // The new position is known before Svelte removes the old controls.
      // Park focus only if its control is going away; otherwise a dialog's
      // focus trap can move it to the header when Next disappears.
      const active = document.activeElement;
      if (
        active &&
        (node.contains(active) ||
          (active === nextButton && nextDisabled) ||
          (active === previousButton && position === 0))
      )
        node.focus({ preventScroll: true });
      await tick();
      if (turn !== generation) return;
      cancelAnimations();
      if (!current && document.activeElement === node)
        (completionButton ?? previousButton)?.focus({ preventScroll: true });
      if (!animation || prefersReducedMotion.current) return;
      const { fromHeight, offset } = animation;
      const timing = { duration: 280, easing: "cubic-bezier(.22,1,.36,1)" };
      const toHeight = node.getBoundingClientRect().height;
      animations.push(
        node.animate(
          [
            { opacity: 0, transform: `translateX(${offset}px)` },
            { opacity: 1, transform: "translateX(0)" },
          ],
          timing,
        ),
      );
      if (Math.abs(fromHeight - toHeight) > 1)
        animations.push(
          node.animate(
            [
              { height: `${fromHeight}px`, overflow: "clip" },
              { height: `${toHeight}px`, overflow: "clip" },
            ],
            timing,
          ),
        );
    }
    // Closed and survey-gated histories still allow explicit review, but never
    // leave a delayed page turn running while the owner has paused advancement.
    if (paused || prefersReducedMotion.current) {
      void swap();
      return;
    }
    const fromHeight = node.getBoundingClientRect().height;
    const direction =
      (getComputedStyle(node).direction === "rtl" ? -1 : 1) *
      (destination > position ? 1 : -1);
    const offset = direction * 8;
    pending = turnRequest;
    const exit = node.animate(
      [
        { opacity: 1, transform: "translateX(0)" },
        { opacity: 0, transform: `translateX(${-offset}px)` },
      ],
      { duration: 160, easing: "ease-in", fill: "forwards" },
    );
    animations.push(exit);
    exit.onfinish = () => {
      void swap({ fromHeight, offset });
    };
  }
</script>

<svelte:document
  onvisibilitychange={() => {
    // A throttled timer might otherwise run just as the document reappears.
    if (document.hidden) cancelAdvance();
  }}
/>

<div
  {@attach paused ? cancelAdvance : undefined}
  onfocusout={(event) => {
    if (
      (countdown || pending?.automatic) &&
      !(
        event.relatedTarget instanceof Node &&
        event.currentTarget.contains(event.relatedTarget)
      )
    )
      cancelAdvance();
  }}
  class={[
    "@container/one-at-a-time",
    comparison && "rounded-xl bg-sky-lightest",
  ]}
>
  <div
    class={[
      "grid",
      comparison
        ? `
          p-3
          @md/one-at-a-time:p-6
        `
        : "gap-2",
      pairwise &&
        `
          gap-4
          @md/one-at-a-time:gap-5
        `,
      comparison?.method === "bws" && "gap-1",
    ]}
  >
    <header
      class={[
        "flex min-w-0 flex-wrap items-center gap-y-2",
        comparison
          ? `
            justify-end gap-x-3 wrap-anywhere
            compact-ballot:gap-x-1.5 compact-ballot:gap-y-1
          `
          : "justify-between gap-x-2",
      ]}
    >
      {#if progress}
        {@const { counts, ...bar } = progress}
        <div class="flex min-w-0 flex-1 items-center gap-2">
          <ProgressBar {...bar} />
          <span
            dir={comparison ? undefined : "ltr"}
            aria-hidden={comparison ? undefined : true}
            aria-live={comparison ? "polite" : undefined}
            aria-atomic={comparison ? true : undefined}
            class="
              shrink-0 text-xs font-normal whitespace-nowrap text-ink-light
              tabular-nums
            ">{counts ?? bar.valueText}</span
          >
        </div>
      {/if}
      {#if !comparison}
        <p
          class={[
            "min-w-0 text-sm wrap-anywhere text-ink-light",
            progress ? "sr-only" : "flex-1",
          ]}
          aria-live="polite"
          aria-atomic="true"
        >
          {#if current && !liveEnd && !progress}
            {m.mapping_preview_position({
              current: formatExactAmount(position + 1),
              total: formatExactAmount(statements.length),
            })}
          {/if}
          {#if countdown}
            {m.mapping_preview_next_in_second()}
          {/if}
        </p>
      {/if}
      <div
        class={[
          "flex items-center gap-2",
          comparison && "compact-ballot:gap-1",
        ]}
      >
        <Button
          variant="neutral"
          size="icon"
          class="min-h-11 min-w-11"
          bind:ref={previousButton}
          aria-label={m.authoring_previous()}
          disabled={position === 0 || comparison?.backwardDisabled}
          onclick={() => {
            navigate({ destination: position - 1, automatic: false });
          }}><Icon name="back" /></Button
        >
        {#if current !== undefined || !comparison}
          <Button
            variant="neutral"
            size="icon"
            class="relative isolate min-h-11 min-w-11 overflow-hidden"
            bind:ref={nextButton}
            aria-label={m.authoring_next()}
            disabled={nextDisabled}
            onclick={() => {
              navigate({ destination: position + 1, automatic: false });
            }}
          >
            <span
              {@attach fillCountdown}
              hidden={!countdown}
              class="
                pointer-events-none absolute inset-0 -z-1 origin-left
                bg-primary-lightest
                rtl:origin-right
              "
              aria-hidden="true"
            ></span>
            <Icon name="forward" />
          </Button>
        {/if}
      </div>
      {#if comparison && (current ?? comparison.help)}
        <div class="min-w-0 basis-full">
          <div
            class="
              @container/contextual-help flex items-center justify-between gap-2
            "
          >
            {#if current}
              <h3
                class={[
                  "min-w-0 font-semibold text-ink-dark",
                  pairwise
                    ? `
                      text-xl/6 tracking-ui
                      @md/one-at-a-time:text-title-sm
                    `
                    : "text-base",
                ]}>{prompt}</h3
              >
            {/if}
            {#if comparison.help}
              <div class="ms-auto max-w-2/5 shrink-0">
                {@render comparison.help()}
              </div>
            {/if}
          </div>
          {#if current}
            <p
              id={instructionId}
              class={pairwise || comparison.instruction === undefined
                ? "sr-only"
                : "text-sm text-ink-light"}
            >
              {comparison.instruction ??
                (pairwise
                  ? m.participant_comparison_pairwise_advance()
                  : m.participant_comparison_bws_advance())}
            </p>
          {/if}
        </div>
      {/if}
    </header>
    <div
      {@attach attachFrame}
      class={[
        `
          min-w-0 rounded-xl
          focus-visible:outline-2 focus-visible:outline-primary-dark
        `,
        comparison && "[&>article]:shadow-sm",
      ]}
      role="group"
      aria-describedby={current && comparison ? instructionId : undefined}
      aria-label={current
        ? (statementLabel?.(current) ?? current.title ?? prompt)
        : undefined}
      tabindex="-1"
    >
      {#if current}
        {#key current.id}{@render card(
            current,
            advanceAfterVote,
            isAdvancing,
          )}{/key}
      {/if}
      <div role="status">
        {#if !current && liveEnd}
          {@render liveEnd()}
        {:else if !current}
          <EmptyState
            variant="completion"
            title={comparison?.completion.title ?? m.mapping_preview_complete()}
            description={comparison?.completion.description ??
              m.mapping_preview_thanks()}
          >
            {#snippet actions()}
              {#if comparison?.completion.action}
                <Button
                  bind:ref={completionButton}
                  variant="solid"
                  size="control"
                  class="mt-4 max-w-full"
                  onclick={comparison.completion.action.onclick}
                >
                  <span class="min-w-0 wrap-anywhere whitespace-normal">
                    {comparison.completion.action.label}
                  </span>
                </Button>
              {/if}
            {/snippet}
          </EmptyState>
        {/if}
      </div>
    </div>
  </div>
</div>
