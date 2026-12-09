<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  let {
    index,
    count,
    ongo,
    showPosition = true,
  }: {
    index: number;
    count: number;
    ongo: (next: number) => void;
    showPosition?: boolean;
  } = $props();
</script>

<div class="flex w-full flex-wrap items-center justify-between gap-2">
  <Button
    size="control"
    variant="neutral"
    disabled={index <= 0}
    onclick={() => {
      ongo(index - 1);
    }}>{m.authoring_previous()}</Button
  >
  {#if showPosition}<span role="status" class="text-sm text-ink-light"
      >{m.mapping_preview_position({
        current: formatExactAmount(index + 1),
        total: formatExactAmount(count),
      })}</span
    >{/if}
  <Button
    size="control"
    variant="neutral"
    disabled={index >= count - 1}
    onclick={() => {
      ongo(index + 1);
    }}>{m.authoring_next()}</Button
  >
</div>
