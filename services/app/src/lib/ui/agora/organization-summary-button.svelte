<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import { collectionSecondaryAction } from "$ui/shared/collection-secondary-action.js";

  let {
    name,
    additionalCount,
    label,
    compact = false,
    action,
    ref = $bindable(null),
    marks,
  }: {
    name: string;
    additionalCount: number;
    label?: string;
    compact?: boolean;
    action: { href: string } | { open: boolean; show: () => void };
    ref?: HTMLElement | null;
    marks: Snippet;
  } = $props();

  const count = $derived(formatAmount(additionalCount));
  const summary = $derived(
    additionalCount
      ? m.project_workspace_organizations_summary({ name, count })
      : name,
  );
</script>

<Button
  variant={compact ? "unstyled" : "neutral"}
  size="control"
  class={compact
    ? collectionSecondaryAction
    : `
      relative z-1 min-h-11 w-fit max-w-full justify-start gap-3 rounded-xl p-2
      pe-4 text-start text-ink-light
    `}
  aria-haspopup={"open" in action ? "dialog" : undefined}
  aria-expanded={"open" in action ? action.open : undefined}
  aria-label={label ? `${label}: ${summary}` : summary}
  title={summary}
  bind:ref
  {..."href" in action ? { href: action.href } : { onclick: action.show }}
>
  {@render marks()}
  <span class="flex min-w-0 items-center gap-1" aria-hidden="true">
    <bdi
      class={compact ? "min-w-0 wrap-anywhere whitespace-normal" : "truncate"}
      >{name}</bdi
    >
    {#if additionalCount}<bdi dir="ltr" class="shrink-0 whitespace-nowrap"
        >+{count}</bdi
      >{/if}
  </span>
</Button>
