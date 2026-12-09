<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  let {
    form,
    page,
    pageOffset = 0,
    total,
    finishLabel,
    pending = false,
    allowFirstBack = false,
    backLabel = m.authoring_previous(),
    onprevious,
    children,
  }: {
    form: string;
    page: number;
    pageOffset?: number;
    total: number;
    finishLabel?: string;
    pending?: boolean;
    allowFirstBack?: boolean;
    backLabel?: string;
    onprevious: () => void;
    children?: Snippet;
  } = $props();
</script>

<div class="flex w-full flex-wrap items-center justify-between gap-2">
  <Button
    variant="neutral"
    size="control"
    disabled={pending || (page === 0 && !allowFirstBack)}
    onclick={onprevious}>{backLabel}</Button
  >
  <span aria-live="polite"
    >{m.mapping_preview_position({
      current: formatExactAmount(pageOffset + page + 1),
      total: formatExactAmount(total),
    })}</span
  >
  <Button type="submit" {form} variant="solid" size="control" loading={pending}>
    {pageOffset + page + 1 === total && finishLabel
      ? finishLabel
      : m.authoring_next()}
  </Button>
  {@render children?.()}
</div>
