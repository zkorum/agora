<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Icon from "$ui/shared/icon.svelte";

  let { id }: { id?: string } = $props();
</script>

<Icon name="eye" /><span {id}>{m.activity_preview_exit()}</span>
