<script lang="ts">
  let { headingId = "prioritizing-picker-heading" }: { headingId?: string } =
    $props();

  type Goal = "order" | "strength";
  type NextAnswer = "quick" | "fewer" | "end" | "live";
  type Result = "A" | "B" | "C" | "D" | "E";

  let goal = $state<Goal>();
  let nextAnswer = $state<NextAnswer>();
  let canReadAll = $state<boolean>();
  let goalFieldset: HTMLFieldSetElement;

  const goals = [
    { value: "order", label: "Just which options people prefer" },
    { value: "strength", label: "Also how much, for or against" },
  ] as const;

  const followUps = {
    order: {
      question: "What matters more to you?",
      options: [
        { value: "quick", label: "Quick, easy votes" },
        { value: "fewer", label: "Fewer votes per person, more to read" },
      ],
    },
    strength: {
      question: "When do you want to show the ranking?",
      options: [
        { value: "end", label: "At the end" },
        { value: "live", label: "Live, as people vote" },
      ],
    },
  } as const;

  const comparisonNote =
    "No one needs to read every option. Show the ranking live or reveal it at the end.";

  const recommendations = {
    A: {
      title: "Pairwise comparison",
      description:
        "People choose between two options at a time. It is the quickest and simplest way to vote.",
      note: comparisonNote,
    },
    B: {
      title: "Best–worst scaling",
      description:
        "People pick the most and least important of up to four options. It takes fewer votes per person, but each vote needs more reading.",
      note: comparisonNote,
    },
    C: {
      title: "Quadratic voting",
      description:
        "People spread 100 credits across the options. You get a ranking, and you see how much more they prefer one option over another. You can also let them vote against an option.",
      note: "Everyone reviews the full list. The ranking appears when voting closes.",
    },
    D: {
      title: "Quadratic voting, with less to read",
      description:
        "Shorten the list, send it in advance, or keep voting open longer. The other methods are faster, but they do not show how much people prefer or oppose an option.",
      note: "Still too long? Run a quick pairwise round first, then enter the top options in a quadratic vote.",
    },
    E: {
      title: "Choose what matters more",
      description:
        "No method shows both a live ranking and how much people prefer each option.",
      note: "With enough time, you can run a live round first and a quadratic vote afterward.",
    },
  };

  const result = $derived.by((): Result | undefined => {
    switch (nextAnswer) {
      case "quick":
        return "A";
      case "fewer":
        return "B";
      case "live":
        return "E";
      case "end":
        if (canReadAll !== undefined) return canReadAll ? "C" : "D";
        break;
    }
  });
  const recommendation = $derived(result ? recommendations[result] : undefined);

  function selectGoal(value?: Goal) {
    goal = value;
    selectFollowUp();
  }

  function selectFollowUp(value?: NextAnswer) {
    nextAnswer = value;
    canReadAll = undefined;
  }

  function reset() {
    selectGoal();
    goalFieldset?.querySelector("input")?.focus();
  }
</script>

<section
  aria-labelledby={headingId}
  class="my-8 rounded-2xl border border-border bg-sky-white p-5 text-ink-base sm:p-6"
>
  <h4 id={headingId} class="mb-4 text-xl font-semibold text-ink-darkest">
    Which voting method fits your session?
  </h4>

  <fieldset bind:this={goalFieldset}>
    <legend class="font-semibold">What do you want to find out?</legend>
    <p class="mt-1 text-sm text-secondary-foreground italic">
      Someone may like two ideas but want one much more, or be strongly against
      a third.
    </p>
    <div class="mt-2 grid gap-2">
      {#each goals as option (option.value)}
        <label class="flex cursor-pointer items-start gap-2">
          <input
            type="radio"
            name={headingId + "-goal"}
            checked={goal === option.value}
            onchange={() => selectGoal(option.value)}
            class="mt-1 shrink-0 accent-primary-base"
          />
          <span>{option.label}</span>
        </label>
      {/each}
    </div>
  </fieldset>

  {#if goal}
    {@const followUp = followUps[goal]}
    <fieldset class="mt-4">
      <legend class="font-semibold">{followUp.question}</legend>
      <div class="mt-2 grid gap-2">
        {#each followUp.options as option (option.value)}
          <label class="flex cursor-pointer items-start gap-2">
            <input
              type="radio"
              name={headingId + "-follow-up"}
              checked={nextAnswer === option.value}
              onchange={() => selectFollowUp(option.value)}
              class="mt-1 shrink-0 accent-primary-base"
            />
            <span>{option.label}</span>
          </label>
        {/each}
      </div>
    </fieldset>
  {/if}

  {#if nextAnswer === "end"}
    <fieldset class="mt-4">
      <legend class="font-semibold">
        Does everyone have time to read all the options?
      </legend>
      <div class="mt-2 grid gap-2">
        {#each [true, false] as answer (answer)}
          <label class="flex cursor-pointer items-start gap-2">
            <input
              type="radio"
              name={headingId + "-reading-time"}
              checked={canReadAll === answer}
              onchange={() => (canReadAll = answer)}
              class="mt-1 shrink-0 accent-primary-base"
            />
            <span>{answer ? "Yes" : "No"}</span>
          </label>
        {/each}
      </div>
    </fieldset>
  {/if}

  <div class="mt-4" aria-live="polite">
    {#if recommendation}
      <div class="space-y-2 rounded-xl bg-primary-lightest/60 p-4">
        <p class="text-sm font-semibold text-primary-dark">We suggest</p>
        <h5 class="text-lg font-semibold text-ink-darkest">
          {recommendation.title}
        </h5>
        <p>{recommendation.description}</p>
        {#if result === "E"}
          <ul class="list-disc space-y-1 ps-5">
            <li>
              To see the preference order and how much: quadratic voting, with
              the result revealed at the end.
            </li>
            <li>
              To see a live ranking: pairwise or best–worst, but these do not
              take the degree of preference into account.
            </li>
          </ul>
        {/if}
        <p class="text-sm italic">{recommendation.note}</p>
      </div>
    {:else}
      <p class="text-sm text-secondary-foreground">
        Answer to see which method fits your project.
      </p>
    {/if}
  </div>
  {#if goal}
    <button
      type="button"
      class="mt-4 cursor-pointer text-sm font-semibold text-primary-dark underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary-base"
      onclick={reset}
    >
      Start over
    </button>
  {/if}
</section>
