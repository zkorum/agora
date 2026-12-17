<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import SearchField from "./search-field.svelte";

  let {
    label,
    value = $bindable(""),
    ref = $bindable(null),
    submitLabel,
    maxlength,
    onsubmit,
  }: {
    label: string;
    value?: string;
    ref?: HTMLInputElement | null;
    submitLabel?: string;
    maxlength?: number;
    onsubmit: () => void;
  } = $props();

  function updateDraft(next: string) {
    value = next;
    if (next === "") onsubmit();
  }
</script>

<form
  role="search"
  aria-label={label}
  class="
    flex max-w-full min-w-0 items-center gap-2
    max-sm:w-full max-sm:[--search-field-width:100%]
  "
  onsubmit={(event) => {
    event.preventDefault();
    onsubmit();
  }}
>
  <SearchField
    {label}
    {maxlength}
    bind:ref
    bind:value={() => value, updateDraft}
  />
  <Button size="control" type="submit" class="h-10.5 shrink-0">
    {submitLabel ?? m.explore_search()}
  </Button>
</form>
