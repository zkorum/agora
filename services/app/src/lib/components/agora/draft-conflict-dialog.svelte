<script lang="ts">
  import type { VisibilityMethod } from "#lib/api/results-visibility.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { DraftEditConflict } from "$logic/agora/draft-edit-comparison.js";
  import type { EditChoice } from "$logic/shared/compare-edit.js";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";

  import { presentDraftConflict } from "./draft-conflict-presentation.js";
  import EditConflictDialog from "./edit-conflict-dialog.svelte";

  let {
    conflicts,
    itemLabels,
    visibilityMethod,
    onclose,
  }: {
    conflicts: readonly DraftEditConflict[];
    itemLabels?: ReadonlyMap<string, string>;
    visibilityMethod?: VisibilityMethod;
    onclose: (choices?: ReadonlyMap<string, EditChoice>) => void;
  } = $props();
  const rows = $derived(
    conflicts.map((conflict) =>
      presentDraftConflict({ conflict, itemLabels, visibilityMethod }),
    ),
  );
</script>

<EditConflictDialog
  conflicts={rows}
  oncancel={() => {
    onclose();
  }}
  onresolve={onclose}
>
  {#snippet renderValue(value: (typeof rows)[number]["current"])}
    {#if value.rich && value.text}
      <RichTextDisplay html={value.text} presentation="inherit" />
    {:else}
      <span dir="auto" class="block wrap-anywhere whitespace-pre-wrap"
        >{value.text?.length ? value.text : m.editor_conflict_empty()}</span
      >
    {/if}
  {/snippet}
</EditConflictDialog>
