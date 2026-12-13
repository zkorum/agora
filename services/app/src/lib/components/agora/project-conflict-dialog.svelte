<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import EditConflictDialog from "./edit-conflict-dialog.svelte";
  import type {
    ProjectChoices,
    ProjectConflictReview,
  } from "./project-settings-review.js";

  let {
    review,
    onclose,
  }: {
    review: ProjectConflictReview;
    onclose: (choices?: ProjectChoices) => void;
  } = $props();
</script>

<EditConflictDialog
  conflicts={review.conflicts}
  oncancel={() => {
    onclose();
  }}
  onresolve={onclose}
>
  {#snippet renderValue(value: string)}
    <span dir="auto" class="block wrap-anywhere whitespace-pre-wrap"
      >{value || m.editor_conflict_empty()}</span
    >
  {/snippet}
</EditConflictDialog>
