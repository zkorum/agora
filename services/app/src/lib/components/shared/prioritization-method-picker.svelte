<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";

  let { showHeading = true }: { showHeading?: boolean } = $props();
  const id = $props.id();
  const goals = [
    { value: "order", label: m.landing_methods_order },
    { value: "strength", label: m.landing_methods_strength },
  ] as const;
  const followUps = {
    order: {
      question: m.landing_methods_tradeoff,
      options: [
        { value: "pairwise", label: m.landing_methods_quick },
        { value: "bws", label: m.landing_methods_fewer },
      ],
    },
    strength: {
      question: m.landing_methods_timing,
      options: [
        { value: "end", label: m.landing_methods_end },
        { value: "live", label: m.landing_methods_live },
      ],
    },
  } as const;
  const readingTime = [
    { value: "qv", label: m.landing_methods_yes },
    { value: "shortlist", label: m.landing_methods_no },
  ] as const;
  const recommendations = {
    pairwise: {
      title: m.draft_preview_pairwise,
      description: m.landing_methods_pairwise,
      note: m.landing_methods_comparison_note,
    },
    bws: {
      title: m.draft_preview_bws,
      description: m.landing_methods_bws,
      note: m.landing_methods_comparison_note,
    },
    qv: {
      title: m.draft_preview_qv,
      description: m.landing_methods_qv,
      note: m.landing_methods_qv_note,
    },
    shortlist: {
      title: m.landing_methods_short,
      description: m.landing_methods_short_description,
      note: m.landing_methods_short_note,
    },
    live: {
      title: m.landing_methods_choose,
      description: m.landing_methods_choose_description,
      note: m.landing_methods_choose_note,
    },
  };
  type Goal = keyof typeof followUps;
  type Preference = (typeof followUps)[Goal]["options"][number]["value"];
  type ReadingTime = (typeof readingTime)[number]["value"];

  let goal = $state<Goal>();
  let preference = $state<Preference>();
  let time = $state<ReadingTime>();
  const method = $derived(preference === "end" ? time : preference);

  function selectPreference(value?: Preference) {
    preference = value;
    time = undefined;
  }

  function selectGoal(value?: Goal) {
    goal = value;
    selectPreference();
  }

  function selectTime(value: ReadingTime) {
    time = value;
  }

  function reset() {
    selectGoal();
    document.getElementById(`${id}-first`)?.querySelector("input")?.focus();
  }
</script>

<section
  aria-labelledby={showHeading ? id : undefined}
  class="
    @container my-6 space-y-5 rounded-2xl border border-border bg-sky-white p-4
    text-ink-base
    sm:p-6
  "
>
  {#if showHeading}
    <h4 {id} class="text-xl font-semibold text-ink-darkest"
      >{m.landing_methods_heading()}</h4
    >
  {/if}
  <fieldset id={`${id}-first`}>
    <legend class="font-semibold">{m.landing_methods_goal()}</legend>
    <p class="mt-1 text-sm text-secondary-foreground"
      >{m.landing_methods_example()}</p
    >
    <div
      class="
        mt-3 grid gap-2
        @md:grid-cols-2
      "
    >
      {#each goals as option (option.value)}
        <SelectionCard
          compact
          mode="radio"
          name={`${id}-goal`}
          value={option.value}
          checked={goal === option.value}
          onselect={selectGoal}
        >
          {#snippet heading()}{option.label()}{/snippet}
        </SelectionCard>
      {/each}
    </div>
  </fieldset>
  {#if goal}
    {@const followUp = followUps[goal]}
    <fieldset>
      <legend class="font-semibold">{followUp.question()}</legend>
      <div
        class="
          mt-3 grid gap-2
          @md:grid-cols-2
        "
      >
        {#each followUp.options as option (option.value)}
          <SelectionCard
            compact
            mode="radio"
            name={`${id}-preference`}
            value={option.value}
            checked={preference === option.value}
            onselect={selectPreference}
          >
            {#snippet heading()}{option.label()}{/snippet}
          </SelectionCard>
        {/each}
      </div>
    </fieldset>
  {/if}
  {#if preference === "end"}
    <fieldset>
      <legend class="font-semibold">{m.landing_methods_read()}</legend>
      <div class="mt-3 grid grid-cols-2 gap-2">
        {#each readingTime as option (option.value)}
          <SelectionCard
            compact
            mode="radio"
            name={`${id}-time`}
            value={option.value}
            checked={time === option.value}
            onselect={selectTime}
          >
            {#snippet heading()}{option.label()}{/snippet}
          </SelectionCard>
        {/each}
      </div>
    </fieldset>
  {/if}
  <div aria-live="polite" aria-atomic="true">
    {#if method}
      {@const recommendation = recommendations[method]}
      <div class="space-y-2 rounded-xl bg-primary-lightest/60 p-4">
        <p class="text-sm font-semibold text-primary-dark"
          >{m.landing_methods_suggest()}</p
        >
        <h5 class="text-lg font-semibold text-ink-darkest"
          >{recommendation.title()}</h5
        >
        <p>{recommendation.description()}</p>
        {#if method === "live"}
          <ul class="list-disc space-y-1 ps-5">
            <li>{m.draft_preview_qv()}: {m.landing_methods_qv_note()}</li>
            <li
              >{m.draft_preview_pairwise()} / {m.draft_preview_bws()}: {m.landing_methods_comparison_note()}</li
            >
          </ul>
        {/if}
        <p class="text-sm italic">{recommendation.note()}</p>
      </div>
    {:else}
      <p class="text-sm text-secondary-foreground">{m.landing_methods_wait()}</p
      >
    {/if}
  </div>
  {#if goal}
    <Button
      type="button"
      variant="unstyled"
      class="min-h-11 font-semibold text-primary-dark underline"
      onclick={reset}>{m.landing_methods_reset()}</Button
    >
  {/if}
</section>
