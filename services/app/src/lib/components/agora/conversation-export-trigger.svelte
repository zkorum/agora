<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    id,
    ref = $bindable(null),
    expanded,
    loading = false,
    disabled = false,
    onclick,
  }: {
    id?: string;
    ref: HTMLElement | null;
    expanded?: boolean;
    loading?: boolean;
    disabled?: boolean;
    onclick: (event: MouseEvent & { currentTarget: HTMLElement }) => void;
  } = $props();
</script>

<Button
  {id}
  bind:ref
  variant="unstyled"
  aria-haspopup="dialog"
  aria-expanded={expanded}
  {loading}
  {disabled}
  class="
    order-1 ms-auto inline-flex min-h-8 max-w-full cursor-pointer items-center
    gap-1.5 rounded-md px-1.5 py-1 text-start text-xs font-medium text-ink-base
    hover:bg-sky-lightest hover:text-primary-dark
    focus-visible:outline-2 focus-visible:outline-offset-2
    focus-visible:outline-primary-base
    disabled:cursor-default disabled:opacity-60
  "
  {onclick}
>
  {#if !loading}
    <span class="icon-[lucide--download] size-3.5 shrink-0" aria-hidden="true"
    ></span>
  {/if}
  <span class="min-w-0 wrap-anywhere">{m.conversation_export_title()}</span>
</Button>
