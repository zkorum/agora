<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  import StatementGroupActions from "./statement-group-actions.svelte";

  let {
    linked,
    count,
    disabled,
    onremoveall,
    onchangeSelection,
    children,
    headingId,
  }: {
    linked: boolean;
    count: number;
    disabled: boolean;
    onremoveall: () => void;
    onchangeSelection?: () => void;
    children: Snippet;
    headingId?: string;
  } = $props();
  const id = $props.id();
  const name = $derived(
    linked ? m.linked_statement_origin() : m.linked_seed_added_manually(),
  );
  let expanded = $state(true);
</script>

{#if count > 0}
  <div class="grid min-w-0 gap-2">
    <div class="flex items-center justify-between gap-2">
      <h3 id={headingId}>
        <Button
          variant="quiet"
          size="control"
          aria-expanded={expanded}
          aria-controls={id}
          onclick={() => (expanded = !expanded)}
        >
          <span
            class={[
              "icon-[lucide--chevron-down] size-4 shrink-0",
              !expanded && "rotate-180",
            ]}
            aria-hidden="true"
          ></span>
          {#if linked}
            <span
              class="icon-[lucide--link-2] size-4 shrink-0"
              aria-hidden="true"
            ></span>
          {/if}
          {name} ({formatAmount(count)})
        </Button>
      </h3>
      <StatementGroupActions
        {name}
        {disabled}
        {onremoveall}
        {onchangeSelection}
      />
    </div>
    <div {id} hidden={!expanded} class="grid min-w-0 gap-3">
      {@render children()}
    </div>
  </div>
{/if}
