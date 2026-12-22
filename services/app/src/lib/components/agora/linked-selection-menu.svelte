<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Popover from "$ui/shared/popover.svelte";

  let {
    disabled,
    more,
    availableIds,
    checkedIds,
    recommendedIds,
    onreplace,
  }: {
    disabled: boolean;
    more: boolean;
    availableIds: ReadonlySet<string>;
    checkedIds: ReadonlySet<string>;
    recommendedIds: readonly string[];
    onreplace: (ids: string[]) => void;
  } = $props();

  let open = $state(false);
  const actionClass = "min-h-11 justify-start text-start whitespace-normal";

  function choose(ids: string[]) {
    open = false;
    onreplace(ids);
  }
</script>

<Popover
  raised
  bind:open
  label={m.linked_selection_menu()}
  contentProps={{ dir: getTextDirection(), class: "grid min-w-48 p-1" }}
>
  {#snippet triggerButton({ props })}
    <Button
      {...props}
      {disabled}
      variant="quiet"
      size="control"
      class="min-h-11 text-ink-base"
    >
      {m.linked_selection_menu()}
      <span class="icon-[lucide--chevron-down] size-4" aria-hidden="true"
      ></span>
    </Button>
  {/snippet}
  {#if recommendedIds.length}
    <Button
      variant="quiet"
      size="control"
      class={actionClass}
      disabled={disabled ||
        (checkedIds.size === recommendedIds.length &&
          recommendedIds.every((id) => checkedIds.has(id)))}
      onclick={() => {
        choose([...recommendedIds]);
      }}>{m.linked_picker_select_recommended()}</Button
    >
  {/if}
  <Button
    variant="quiet"
    size="control"
    class={actionClass}
    disabled={disabled || [...availableIds].every((id) => checkedIds.has(id))}
    onclick={() => {
      choose([...new Set([...checkedIds, ...availableIds])]);
    }}>{more ? m.linked_select_loaded() : m.linked_mapping_select_all()}</Button
  >
  <Button
    variant="quiet"
    size="control"
    class={actionClass}
    disabled={disabled || !checkedIds.size}
    onclick={() => {
      choose([]);
    }}>{m.linked_picker_deselect_all()}</Button
  >
</Popover>
