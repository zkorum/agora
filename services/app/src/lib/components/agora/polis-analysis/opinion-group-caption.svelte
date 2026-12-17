<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { PolisOpinionGroup } from "$logic/agora/polis-analysis.js";
  import { formatExactAmount as fmt } from "$logic/shared/format-amount.js";

  let { group, total }: { group: PolisOpinionGroup; total: number } = $props();
</script>

<div class="min-w-0 space-y-2">
  <h3 class="text-lg font-semibold wrap-anywhere">{group.name}</h3>
  <p class="text-sm text-ink-base">
    {m.polis_analysis_group_size({
      count: fmt(group.participantCount),
      total: fmt(total),
      percent: fmt(
        total ? Math.round((100 * group.participantCount) / total) : 0,
      ),
    })}
  </p>
  <p class="max-w-prose text-base wrap-anywhere text-ink-base"
    >{group.description}</p
  >
</div>
