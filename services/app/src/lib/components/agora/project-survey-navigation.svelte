<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    form,
    onprevious,
    backLabel = m.authoring_previous(),
    nextLabel = m.authoring_next(),
    position,
    backDisabled = false,
    pending = false,
    disabled = false,
  }: {
    form: string;
    onprevious: () => void;
    backLabel?: string;
    nextLabel?: string;
    position?: string;
    backDisabled?: boolean;
    pending?: boolean;
    disabled?: boolean;
  } = $props();
</script>

<div
  class={[
    "w-full items-center gap-2",
    position
      ? `
        grid grid-cols-[1fr_auto_1fr]
        *:first:justify-self-start
        *:last:justify-self-end
      `
      : "flex flex-wrap justify-between",
  ]}
>
  <Button
    variant="neutral"
    size="control"
    disabled={pending || backDisabled}
    onclick={onprevious}>{backLabel}</Button
  >
  {#if position}
    <span role="status" class="text-center text-sm text-ink-light tabular-nums">
      {position}
    </span>
  {/if}
  <Button
    type="submit"
    {form}
    variant="solid"
    size="control"
    loading={pending}
    {disabled}
  >
    {nextLabel}
  </Button>
</div>
