<script lang="ts">
  import type { PolisOpinionGroup } from "$logic/agora/polis-analysis.js";

  let { group }: { group: PolisOpinionGroup } = $props();
</script>

<div class="min-w-0 space-y-2">
  <h3 class="text-lg font-semibold wrap-anywhere">{group.name}</h3>
  <p class="max-w-prose text-base wrap-anywhere text-ink-base"
    >{group.description}</p
  >
</div>
