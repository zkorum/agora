<script lang="ts" generics="Key extends string, Value">
  import type { Snippet } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { EditChoice, EditValues } from "$logic/shared/compare-edit.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";

  // Mount for one review only. Dismissal discards choices, not the editor's draft.
  let {
    conflicts,
    renderValue,
    oncancel,
    onresolve,
  }: {
    conflicts: readonly (EditValues<Value> & {
      key: Key;
      label: string;
      mineUnavailable?: string;
    })[];
    renderValue: Snippet<[Value]>;
    oncancel: () => void;
    onresolve: (choices: ReadonlyMap<Key, EditChoice>) => void;
  } = $props();
  const id = $props.id();
  const options: readonly EditChoice[] = ["current", "mine"];
  const choices = new SvelteMap<Key, EditChoice>();
  const complete = $derived(
    conflicts.length > 0 && conflicts.every(({ key }) => choices.has(key)),
  );
</script>

<Dialog
  internal
  bind:open={
    () => true,
    (open) => {
      if (!open) oncancel();
    }
  }
  dir={getTextDirection()}
  title={m.editor_conflict_title()}
  description={m.editor_conflict_help()}
  closeLabel={m.workspace_dialog_close()}
  footerInset="action"
>
  <div class="grid gap-6">
    {#each conflicts as conflict (conflict.key)}
      <fieldset class="grid min-w-0 gap-2">
        <legend class="mb-1 font-semibold">{conflict.label}</legend>
        <div class="mb-1 text-ink-light">
          <div class="font-medium">{m.editor_conflict_original()}</div>
          {@render renderValue(conflict.original)}
        </div>
        {#each options as choice (choice)}
          <SelectionCard
            mode="radio"
            compact
            name={`${id}-${conflict.key}`}
            value={choice}
            disabled={choice === "mine" && !!conflict.mineUnavailable}
            checked={choices.get(conflict.key) === choice}
            onselect={() => choices.set(conflict.key, choice)}
          >
            {#snippet heading()}
              <span class="font-semibold text-ink-dark">
                {choice === "current"
                  ? m.editor_conflict_current()
                  : m.editor_conflict_mine()}
              </span>
            {/snippet}
            {@render renderValue(conflict[choice])}
          </SelectionCard>
        {/each}
        {#if conflict.mineUnavailable}
          <p class="text-sm text-ink-light">{conflict.mineUnavailable}</p>
        {/if}
      </fieldset>
    {/each}
  </div>
  {#snippet footer()}
    <Button size="control" variant="neutral" onclick={oncancel}
      >{m.editor_conflict_cancel()}</Button
    >
    <Button
      size="control"
      variant="solid"
      disabled={!complete}
      onclick={() => {
        onresolve(choices);
      }}>{m.editor_conflict_apply()}</Button
    >
  {/snippet}
</Dialog>
