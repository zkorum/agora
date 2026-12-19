<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatPercent } from "$logic/shared/format-amount.js";
  import ProgressBar from "$ui/shared/progress-bar.svelte";

  let { completed, total }: { completed: number; total: number } = $props();
</script>

{#if total > 1}
  {@const percent = formatPercent(completed / total)}
  <div class="flex items-center gap-2 px-1 pt-2">
    <ProgressBar
      compact
      label={m.participant_survey_progress()}
      value={completed}
      max={total}
      valueText={percent}
    />
    <span role="status" class="text-xs text-ink-light tabular-nums">
      {percent}
    </span>
  </div>
{/if}
