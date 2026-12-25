<script lang="ts">
  import Dialog from "$ui/shared/dialog.svelte";

  import Text from "$ui/shared/text.svelte";

  import type { PrioritizingMethod } from "./faq-content.js";
  import PrioritizingBallot from "./prioritizing-ballot.svelte";

  let {
    open = $bindable(false),
    selected = $bindable<PrioritizingMethod | "compare">("compare"),
  }: {
    open?: boolean;
    selected?: PrioritizingMethod | "compare";
  } = $props();

  const methods = [
    {
      id: "pairwise",
      label: "Pairwise voting",
      description: "Quick, simple choices between two proposals at a time.",
      icon: "icon-[lucide--arrow-left-right]",
    },
    {
      id: "best-worst",
      label: "Best–worst voting",
      description:
        "Compare the most and least important proposals in small sets.",
      icon: "icon-[lucide--list-checks]",
    },
    {
      id: "quadratic",
      label: "Quadratic voting",
      description: "Use a budget of credits to express how strongly you care.",
      icon: "icon-[lucide--coins]",
    },
  ] as const;
</script>

<Dialog bind:open wide title={selected === "compare" ? "Voting methods" : "Participant preview"}>
  {#if selected !== "compare"}
    <button type="button" class="mb-4 cursor-pointer text-primary-dark underline" onclick={() => (selected = "compare")}>← Methods</button>
  {/if}
  {#if selected === "compare"}
          <div class="grid gap-3 sm:grid-cols-3">
            {#each methods as method (method.id)}
              <button
                type="button"
                onclick={() => (selected = method.id)}
                class="flex cursor-pointer flex-col items-start gap-3 rounded-xl border border-border p-4 text-start hover:border-primary-light hover:bg-primary-lightest/30 focus-visible:outline-2 focus-visible:outline-primary-base"
              >
                <span
                  class="{method.icon} size-6 text-primary-base"
                  aria-hidden="true"
                ></span>
                <Text size="base" weight="semibold" class="text-ink-base"
                  >{method.label}</Text
                >
                <Text size="sm" class="text-secondary-foreground"
                  >{method.description}</Text
                >
                <span class="mt-auto text-sm font-semibold text-primary-dark"
                  >Try it <span aria-hidden="true">→</span></span
                >
              </button>
            {/each}
          </div>
        {:else}
          {#key selected}
            <PrioritizingBallot method={selected} />
          {/key}
        {/if}

</Dialog>
