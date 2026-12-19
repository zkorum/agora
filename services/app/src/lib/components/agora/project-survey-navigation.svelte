<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    form,
    onprevious,
    backLabel = m.authoring_previous(),
    nextLabel = m.authoring_next(),
    backDisabled = false,
    pending = false,
    disabled = false,
  }: {
    form: string;
    onprevious: () => void;
    backLabel?: string;
    nextLabel?: string;
    backDisabled?: boolean;
    pending?: boolean;
    disabled?: boolean;
  } = $props();
</script>

<div class="flex w-full flex-wrap items-center justify-between gap-2">
  <Button
    variant="neutral"
    size="control"
    disabled={pending || backDisabled}
    onclick={onprevious}>{backLabel}</Button
  >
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
