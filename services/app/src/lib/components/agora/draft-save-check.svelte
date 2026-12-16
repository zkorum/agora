<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type {
    DraftSaveAttempt,
    DraftSaveOperation,
  } from "$state/agora/draft-save.js";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  let {
    status,
    operation,
    check,
  }: {
    status: DraftSaveAttempt["kind"];
    operation: DraftSaveOperation | undefined;
    check: () => void;
  } = $props();
</script>

<!-- The initial Save owns its spinner. Once offered, keep Check again
     mounted across receipt checks and the subsequent Setup refresh. -->
{#if operation !== "saving"}
  <ReadRetry
    message={status === "refreshing"
      ? m.published_comparison_saved_refresh()
      : m.mapping_draft_unconfirmed()}
    label={m.project_create_check_again()}
    loading={operation === "checking"}
    retry={check}
  />
{/if}
