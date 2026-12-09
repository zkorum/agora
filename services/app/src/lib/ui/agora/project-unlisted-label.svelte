<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Icon from "$ui/shared/icon.svelte";
</script>

<span
  class="
    inline-flex items-center gap-1 text-xs font-normal whitespace-nowrap
    text-ink-light
  "
>
  <Icon name="link" size={12} />{m.collection_unlisted()}
</span>
