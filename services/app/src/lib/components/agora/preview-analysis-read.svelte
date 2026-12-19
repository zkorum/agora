<script lang="ts">
  import { onMount } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import type { PreviewAnalysisReads } from "./preview-analysis-reads.js";

  let {
    reads,
    checkpointId,
  }: {
    reads: Pick<PreviewAnalysisReads, "load" | "failed" | "loading">;
    checkpointId?: string;
  } = $props();

  onMount(() => {
    if (!reads.failed(checkpointId)) void reads.load(checkpointId);
  });
</script>

{#if reads.failed(checkpointId)}
  <ReadRetry
    message={m.participant_conversation_load_error()}
    loading={reads.loading(checkpointId)}
    retry={() => void reads.load(checkpointId)}
  />
{:else}
  <LoadingStatus label={m.participant_conversation_loading()} />
{/if}
