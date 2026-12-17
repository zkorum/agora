<script lang="ts" generics="Item extends SelectItem">
  import Combobox from "./combobox.svelte";
  import Select from "./select.svelte";
  import { type SelectProps, shouldShowSelectionSearch } from "./selection.js";
  import type { SelectItem } from "./view-types.js";

  type Props = Pick<
    Extract<SelectProps<Item>, { type: "single" }>,
    "items" | "value" | "placeholder" | "hint" | "dir" | "disabled"
  > & { label: string; required?: boolean };
  let {
    items,
    value = $bindable(),
    required = false,
    ...field
  }: Props = $props();

  const Picker = $derived(
    shouldShowSelectionSearch(items.length) ? Combobox : Select,
  );
</script>

<Picker
  type="single"
  variant="field"
  {...field}
  {items}
  bind:value
  rootProps={{ required }}
/>
