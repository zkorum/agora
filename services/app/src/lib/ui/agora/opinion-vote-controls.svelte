<script lang="ts">
  import { RadioGroup } from "bits-ui";

  import * as m from "#lib/paraglide/messages.js";
  import Icon from "$ui/shared/icon.svelte";

  import type { OpinionVoteControlsProps } from "./view-types.js";

  let {
    label,
    labelledby,
    selected,
    onvote,
    disabled = false,
    locked = false,
    activation = "select",
  }: OpinionVoteControlsProps & {
    labelledby?: string;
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
  <RadioGroup.Root
    orientation="horizontal"
    bind:value={() => selected ?? "", change}
    disabled={disabled || onvote === undefined}
    readonly={locked}
    class="
      grid w-full max-w-104 grid-cols-3 gap-0.5
      @3xs/votes:gap-1
      @2xs/votes:gap-2
      @min-[26rem]/votes:gap-4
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
            bg-sky-white px-0.5 py-1.5 text-center text-[0.8125rem]/4
            font-medium text-ink-base
            focus-visible:outline-2 focus-visible:outline-offset-1
            enabled:not-data-readonly:active:brightness-94
            disabled:cursor-not-allowed disabled:opacity-45
            aria-checked:border-(--edge) aria-checked:bg-(--tint)
            aria-checked:font-semibold aria-checked:inset-ring
            aria-checked:inset-ring-[color-mix(in_srgb,var(--edge)_30%,transparent)]
            enabled:aria-checked:not-data-readonly:hover:bg-[color-mix(in_srgb,var(--tint)_86%,var(--edge))]
            enabled:not-data-readonly:aria-[checked=false]:hover:bg-(--tint)
            motion-safe:ballot-press
            @3xs/votes:text-sm/4
            @min-[19rem]/votes:flex-row @min-[19rem]/votes:px-1.5
            @min-[26rem]/votes:min-h-12.5 @min-[26rem]/votes:gap-2
            @min-[26rem]/votes:text-base/6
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
        <span class="max-w-full min-w-0 wrap-anywhere">{choice.label}</span>
      </RadioGroup.Item>
    {/each}
  </RadioGroup.Root>
</div>
