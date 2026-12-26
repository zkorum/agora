<script lang="ts">
  import type { MappingReport } from "#lib/api/mapping-report.js";
  import * as m from "#lib/paraglide/messages.js";

  let { status }: { status: MappingReport["closingResultStatus"] } = $props();
</script>

{#if status === "pending" || status === "failed"}
  <p role="status" class="text-sm text-ink-base">
    {status === "pending"
      ? m.closing_result_pending()
      : m.closing_result_failed()}
  </p>
{/if}
