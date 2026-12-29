<script lang="ts">
  import { RadioGroup } from "bits-ui";

  import * as m from "#lib/paraglide/messages.js";
  import Icon from "$ui/shared/icon.svelte";

  import OpinionVoteBar from "./opinion-vote-bar.svelte";
  import type { OpinionVoteControlsProps } from "./view-types.js";

  let {
    label,
    labelledby,
    selected,
    voteBreakdown,
    opinionSlugId,
    onvote,
    disabled = false,
    locked = false,
    activation = "select",
  }: OpinionVoteControlsProps & {
    labelledby?: string;
    opinionSlugId?: string;
    activation?: "select" | "toggle" | "withdraw";
  } = $props();

  const choices = $derived([
    {
      value: "disagree",
      label: m.authoring_disagree(),
      color: "bg-yellow-base",
      states:
        "[--edge:#e19511] [--tint:var(--yellow-lightest)] focus-visible:outline-yellow-darkest aria-checked:text-yellow-darkest",
    },
    {
      value: "pass",
      label: m.authoring_unsure(),
      color: "bg-sky-base",
      states:
        "[--edge:#777482] [--tint:var(--sky-lighter)] focus-visible:outline-ink-base aria-checked:text-ink-base",
    },
    {
      value: "agree",
      label: m.authoring_agree(),
      color: "bg-primary-base",
      states:
        "[--edge:var(--primary-base)] [--tint:var(--primary-lightest)] focus-visible:outline-primary-dark aria-checked:text-primary-dark",
    },
  ] as const);
  function change(next: string): void {
    const choice = choices.find((item) => item.value === next);
    if (choice) onvote?.(choice.value);
  }

  function reselect(event: Event) {
    if (disabled || locked || !selected) return;
    event.preventDefault();
    onvote?.(selected);
  }
</script>

<div class="@container/votes min-w-0">
  <div
    class="
      grid w-full max-w-104 grid-cols-[repeat(3,1fr)] gap-x-0.5
      max-sm:mx-auto
      @min-[19rem]/votes:gap-x-1
      @min-[22rem]/votes:gap-x-2
      @min-[26rem]/votes:gap-x-4
    "
  >
    <RadioGroup.Root
      orientation="horizontal"
      bind:value={() => selected ?? "", change}
      disabled={disabled || onvote === undefined}
      readonly={locked}
      class="
        col-span-full grid grid-cols-[repeat(3,1fr)] gap-x-[inherit]
        supports-[grid-template-columns:subgrid]:grid-cols-subgrid
      "
      aria-label={label}
      aria-labelledby={labelledby}
    >
      {#each choices as choice (choice.value)}
        {@const activate =
          activation !== "select" && selected === choice.value
            ? reselect
            : undefined}
        <RadioGroup.Item
          value={choice.value}
          disabled={activation === "withdraw" && selected !== choice.value}
          onclick={activate}
          onkeydown={(event: KeyboardEvent) => {
            if (event.key !== " " && event.key !== "Enter") return;
            if (event.repeat) event.preventDefault();
            else if (event.key === " ") activate?.(event);
          }}
          class={[
            `
              flex min-h-11 min-w-0 cursor-pointer flex-col items-center
              justify-center gap-1 rounded-lg border border-sky-lighter
              bg-sky-white px-0.5 py-1.5 text-center text-xs/4 font-medium
              wrap-anywhere text-ink-base
              focus-visible:outline-2 focus-visible:outline-offset-1
              enabled:not-data-readonly:active:brightness-94
              disabled:cursor-not-allowed disabled:opacity-45
              aria-checked:border-(--edge) aria-checked:bg-(--tint)
              aria-checked:font-semibold aria-checked:inset-ring
              aria-checked:inset-ring-[color-mix(in_srgb,var(--edge)_30%,transparent)]
              enabled:aria-checked:not-data-readonly:hover:bg-[color-mix(in_srgb,var(--tint)_86%,var(--edge))]
              enabled:not-data-readonly:aria-[checked=false]:hover:bg-(--tint)
              motion-safe:ballot-press
              @min-[16.875rem]/votes:min-w-max
              @min-[16.875rem]/votes:text-[0.8125rem]/4
              @min-[19rem]/votes:text-sm/4
              @min-[25rem]/votes:flex-row @min-[25rem]/votes:px-1
              @min-[25rem]/votes:text-[0.9375rem]/6
              @min-[26rem]/votes:min-h-12.5
            `,
            choice.states,
          ]}
        >
          <span
            class="grid size-4 shrink-0 place-items-center"
            aria-hidden="true"
          >
            {#if selected === choice.value}
              <Icon name="check" size={16} />
            {:else}
              <span class={["size-2 rounded-full", choice.color]}></span>
            {/if}
          </span>
          <span>{choice.label}</span>
        </RadioGroup.Item>
      {/each}
    </RadioGroup.Root>
    {#if voteBreakdown}
      <OpinionVoteBar {voteBreakdown} {opinionSlugId} aligned />
    {/if}
  </div>
</div>
