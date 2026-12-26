<script lang="ts">
  import Button from "$ui/shared/button.svelte";
  import Text from "$ui/shared/text.svelte";

  import type { PrioritizingMethod } from "./faq-content.js";

  let { method }: { method: PrioritizingMethod } = $props();

  const proposals = [
    "Plant more trees",
    "Improve bus services",
    "Create safer crossings",
    "Add more benches",
    "Build more cycle lanes",
    "Improve street lighting",
  ];
  const pairRounds = [
    [0, 1],
    [2, 3],
    [0, 2],
    [1, 3],
    [0, 3],
    [1, 2],
  ];
  const bestWorstRounds = [
    [2, 3, 0, 1],
    [4, 2, 5, 0],
    [1, 4, 3, 5],
  ];
  const creditBudget = 100;
  const creditProposals = proposals.slice(0, 4);

  let roundIndex = $state(0);
  let finished = $state(false);
  let pairAnswers = $state<number[]>(pairRounds.map(() => -1));
  let bestWorstAnswers = $state<
    { most: number | null; least: number | null }[]
  >(bestWorstRounds.map(() => ({ most: null, least: null })));
  let votes = $state(creditProposals.map(() => 0));

  const rounds = $derived(method === "pairwise" ? pairRounds : bestWorstRounds);
  const currentRound = $derived(rounds[roundIndex]);
  const completedRounds = $derived(
    method === "pairwise"
      ? pairAnswers.filter((answer) => answer !== -1).length
      : bestWorstAnswers.filter(
          (answer) => answer.most !== null && answer.least !== null,
        ).length,
  );
  const progress = $derived(
    Math.round((completedRounds / rounds.length) * 100),
  );
  const roundAnswered = $derived(
    method === "pairwise"
      ? pairAnswers[roundIndex] !== -1
      : bestWorstAnswers[roundIndex].most !== null &&
          bestWorstAnswers[roundIndex].least !== null,
  );
  const creditsSpent = $derived(
    votes.reduce((total, vote) => total + vote ** 2, 0),
  );
  const creditsLeft = $derived(creditBudget - creditsSpent);

  function advanceRound() {
    if (roundIndex === rounds.length - 1) {
      finished = true;
    } else {
      roundIndex += 1;
    }
  }

  function choosePair(proposal: number) {
    pairAnswers[roundIndex] = proposal;
    advanceRound();
  }

  function chooseExtreme(kind: "most" | "least", proposal: number) {
    const answer = bestWorstAnswers[roundIndex];
    const other = kind === "most" ? "least" : "most";
    if (answer[kind] === proposal) {
      answer[kind] = null;
    } else {
      answer[kind] = proposal;
      if (answer[other] === proposal) answer[other] = null;
    }
    if (answer.most !== null && answer.least !== null) advanceRound();
  }

  function canAdjust(index: number, delta: number) {
    return (
      creditsSpent - votes[index] ** 2 + (votes[index] + delta) ** 2 <=
      creditBudget
    );
  }

  function adjustVote(index: number, delta: number) {
    if (canAdjust(index, delta)) votes[index] += delta;
  }

  function restart() {
    roundIndex = 0;
    finished = false;
    pairAnswers = pairRounds.map(() => -1);
    bestWorstAnswers = bestWorstRounds.map(() => ({ most: null, least: null }));
    votes = creditProposals.map(() => 0);
  }

  const iconButtonClass =
    "grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-border text-ink-base hover:bg-sky-lightest focus-visible:outline-2 focus-visible:outline-primary-base disabled:cursor-default disabled:opacity-40 sm:size-11";
</script>

{#if finished}
  <div
    class="grid justify-items-center gap-4 rounded-2xl border border-border p-8 text-center sm:p-12"
  >
    <span
      class="grid size-12 place-items-center rounded-full bg-primary-lightest text-primary-base"
      aria-hidden="true"
    >
      <span class="icon-[lucide--check] size-6"></span>
    </span>
    <Text element="h3" size="title-sm" weight="bold" class="text-ink-base"
      >Preview complete</Text
    >
    <Text size="base" class="text-secondary-foreground"
      >You’ve tried the voting method.</Text
    >
    <Button variant="primary" onclick={restart}>Try again</Button>
  </div>
{:else if method === "quadratic"}
  <div class="overflow-hidden rounded-2xl border border-border">
    <div class="px-3 sm:px-6">
      <div
        class="grid grid-cols-[minmax(0,1fr)_7rem_3.5rem] items-center gap-2 border-b border-border py-3 text-xs text-secondary-foreground sm:grid-cols-[minmax(0,1fr)_12rem_7.5rem] sm:gap-4 sm:py-5 sm:text-base"
      >
        <span>Statement</span>
        <span class="text-center">Votes</span>
        <span class="text-center">Credits</span>
      </div>
      {#each creditProposals as proposal, index (proposal)}
        {@const spent = votes[index] ** 2}
        <div
          class="grid grid-cols-[minmax(0,1fr)_7rem_3.5rem] items-center gap-2 border-b border-border py-4 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_12rem_7.5rem] sm:gap-4 sm:py-5"
        >
          <Text size="base" class="min-w-0 text-ink-base sm:text-lg"
            >{proposal}</Text
          >
          <div class="flex items-center justify-center gap-1 sm:gap-3">
            <button
              type="button"
              class={iconButtonClass}
              aria-label={"Vote against " + proposal}
              disabled={!canAdjust(index, -1)}
              onclick={() => adjustVote(index, -1)}
            >
              <span
                class="icon-[lucide--thumbs-down] size-4 sm:size-5"
                aria-hidden="true"
              ></span>
            </button>
            <span
              class="min-w-5 text-center text-sm font-medium tabular-nums sm:min-w-8 sm:text-base {votes[
                index
              ] < 0
                ? 'text-red-darkest'
                : votes[index] > 0
                  ? 'text-green-darkest'
                  : 'text-secondary-foreground'}"
              aria-live="polite"
            >
              {votes[index]}
            </span>
            <button
              type="button"
              class={iconButtonClass}
              aria-label={"Vote for " + proposal}
              disabled={!canAdjust(index, 1)}
              onclick={() => adjustVote(index, 1)}
            >
              <span
                class="icon-[lucide--thumbs-up] size-4 sm:size-5"
                aria-hidden="true"
              ></span>
            </button>
          </div>
          <div class="grid justify-items-center gap-1">
            <div
              class="relative h-12 w-8 overflow-hidden rounded bg-sky-lighter sm:h-16 sm:w-16"
              aria-hidden="true"
            >
              <span
                class="absolute inset-x-0 bottom-0 rounded {votes[index] < 0
                  ? 'bg-red-base'
                  : 'bg-green-base'}"
                style:height={(spent / creditBudget) * 100 + "%"}
              ></span>
            </div>
            <span
              class="text-center text-[10px] text-secondary-foreground sm:text-xs"
              >Credits spent: {spent}</span
            >
          </div>
        </div>
      {/each}
    </div>
    <div
      class="flex flex-wrap items-end justify-between gap-4 border-t border-border bg-sky-white p-4 sm:px-6 sm:py-5"
    >
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-3">
          <Text size="base" weight="medium" class="text-ink-base">
            <span aria-live="polite"
              >{creditsLeft} / {creditBudget} credits left</span
            >
          </Text>
          <span
            class="h-1.5 w-24 overflow-hidden rounded-full bg-sky-lighter"
            aria-hidden="true"
          >
            <span
              class="block h-full rounded-full bg-primary-base transition-[width]"
              style:width={(creditsLeft / creditBudget) * 100 + "%"}
            ></span>
          </span>
        </div>
        <Text size="sm" class="mt-2 text-secondary-foreground"
          >You can submit without spending all your credits.</Text
        >
      </div>
      <Button variant="primary" onclick={() => (finished = true)}
        >Submit votes</Button
      >
    </div>
  </div>
{:else}
  <div class="rounded-2xl border border-border p-4 sm:p-6">
    <div class="flex items-center gap-3" aria-label={progress + "% complete"}>
      <div
        class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-sky-lighter"
        aria-hidden="true"
      >
        <div
          class="h-full rounded-full bg-linear-to-r from-primary-base to-brand-blue transition-[width]"
          style:width={progress + "%"}
        ></div>
      </div>
      <span class="text-xs tabular-nums text-secondary-foreground"
        >{progress}%</span
      >
    </div>

    <div class="mt-4 flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 flex-1">
        <Text element="h3" size="lg" weight="bold" class="text-ink-base">
          {method === "pairwise"
            ? "Which matters more?"
            : "Which matters most? Which least?"}
        </Text>
        <Text size="sm" class="mt-1 text-secondary-foreground">
          {method === "pairwise"
            ? "Choose one proposal. The next pair opens automatically."
            : "Choose Most and Least for two different statements. The next set opens automatically."}
        </Text>
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          class={iconButtonClass}
          aria-label="Previous set"
          disabled={roundIndex === 0}
          onclick={() => (roundIndex -= 1)}
        >
          <span class="icon-[lucide--arrow-left] size-5" aria-hidden="true"
          ></span>
        </button>
        <button
          type="button"
          class={iconButtonClass}
          aria-label="Next set"
          disabled={!roundAnswered}
          onclick={advanceRound}
        >
          <span class="icon-[lucide--arrow-right] size-5" aria-hidden="true"
          ></span>
        </button>
      </div>
    </div>

    {#if method === "pairwise"}
      <div class="mt-6 grid gap-3 sm:grid-cols-2">
        {#each currentRound as proposal (proposal)}
          <button
            type="button"
            aria-pressed={pairAnswers[roundIndex] === proposal}
            onclick={() => choosePair(proposal)}
            class="flex min-h-24 cursor-pointer items-center justify-between gap-3 rounded-xl border p-4 text-start text-base text-ink-base hover:border-primary-light hover:bg-primary-lightest/30 focus-visible:outline-2 focus-visible:outline-primary-base sm:min-h-32 sm:text-lg {pairAnswers[
              roundIndex
            ] === proposal
              ? 'border-primary-base bg-primary-lightest/50'
              : 'border-border bg-sky-white'}"
          >
            {proposals[proposal]}
            <span
              class="grid size-6 shrink-0 place-items-center rounded-full border {pairAnswers[
                roundIndex
              ] === proposal
                ? 'border-primary-base bg-primary-base text-sky-white'
                : 'border-muted-foreground'}"
              aria-hidden="true"
            >
              {#if pairAnswers[roundIndex] === proposal}<span
                  class="icon-[lucide--check] size-4"
                ></span>{/if}
            </span>
          </button>
        {/each}
      </div>
    {:else}
      <div class="mt-6">
        <div
          class="grid grid-cols-[minmax(0,1fr)_3.25rem_3.25rem] items-center gap-2 border-b border-border pb-3 text-sm sm:grid-cols-[minmax(0,1fr)_5rem_5rem] sm:gap-4"
        >
          <span class="text-secondary-foreground">Statement</span>
          <span class="text-center font-medium text-green-darkest">Most</span>
          <span class="text-center font-medium text-red-darkest">Least</span>
        </div>
        {#each currentRound as proposal (proposal)}
          <div
            class="grid grid-cols-[minmax(0,1fr)_3.25rem_3.25rem] items-center gap-2 border-b border-border py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_5rem_5rem] sm:gap-4 sm:py-4"
          >
            <Text size="base" class="text-ink-base sm:text-lg"
              >{proposals[proposal]}</Text
            >
            <button
              type="button"
              aria-label={"Most important: " + proposals[proposal]}
              aria-pressed={bestWorstAnswers[roundIndex].most === proposal}
              onclick={() => chooseExtreme("most", proposal)}
              class="grid size-10 cursor-pointer place-self-center place-items-center rounded-full hover:bg-green-lightest focus-visible:outline-2 focus-visible:outline-primary-base"
            >
              <span
                class="grid size-6 place-items-center rounded-full border {bestWorstAnswers[
                  roundIndex
                ].most === proposal
                  ? 'border-green-darkest bg-green-base text-sky-white'
                  : 'border-muted-foreground'}"
                aria-hidden="true"
              >
                {#if bestWorstAnswers[roundIndex].most === proposal}<span
                    class="icon-[lucide--check] size-4"
                  ></span>{/if}
              </span>
            </button>
            <button
              type="button"
              aria-label={"Least important: " + proposals[proposal]}
              aria-pressed={bestWorstAnswers[roundIndex].least === proposal}
              onclick={() => chooseExtreme("least", proposal)}
              class="grid size-10 cursor-pointer place-self-center place-items-center rounded-full hover:bg-red-lightest focus-visible:outline-2 focus-visible:outline-primary-base"
            >
              <span
                class="grid size-6 place-items-center rounded-full border {bestWorstAnswers[
                  roundIndex
                ].least === proposal
                  ? 'border-red-darkest bg-red-base text-sky-white'
                  : 'border-muted-foreground'}"
                aria-hidden="true"
              >
                {#if bestWorstAnswers[roundIndex].least === proposal}<span
                    class="icon-[lucide--check] size-4"
                  ></span>{/if}
              </span>
            </button>
          </div>
        {/each}
      </div>
    {/if}
  </div>
{/if}
