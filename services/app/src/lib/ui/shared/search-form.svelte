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
    disabled = false,
    onsubmit,
  }: {
    label: string;
    value?: string;
    ref?: HTMLInputElement | null;
    submitLabel?: string;
    maxlength?: number;
    disabled?: boolean;
    onsubmit: () => void;
  } = $props();

  function updateDraft(next: string) {
    value = next;
    if (!disabled && next === "") onsubmit();
  }
</script>

<form
  role="search"
  aria-label={label}
  class="
    flex max-w-full min-w-0 items-center gap-2
    max-sm:w-full max-sm:[--search-field-width:100%]
    @max-[28rem]/collection-toolbar:flex-col
    @max-[28rem]/collection-toolbar:items-stretch
    @max-[21rem]/collection-toolbar:[&>label]:px-2
  "
  onsubmit={(event) => {
    event.preventDefault();
    if (!disabled) onsubmit();
  }}
>
  <SearchField
    {label}
    {maxlength}
    {disabled}
    class="
      placeholder:text-sm
      disabled:cursor-not-allowed disabled:opacity-50
    "
    bind:ref
    bind:value={() => value, updateDraft}
  />
  <Button size="control" type="submit" {disabled} class="h-10.5 shrink-0">
    {submitLabel ?? m.explore_search()}
  </Button>
</form>
