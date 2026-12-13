<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import PrivacyCurtain from "$ui/shared/privacy-curtain.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  let { failed, retry }: { failed: boolean; retry: () => void } = $props();
  const statusId = $props.id();
</script>

<PrivacyCurtain labelledBy={statusId}>
  <p id={statusId} role="status" class="flex items-center gap-2">
    {#if !failed}<Spinner />{/if}
    {failed ? m.auth_session_error() : m.auth_session_checking()}
  </p>
  {#if failed}
    <Button onclick={retry}>{m.auth_retry()}</Button>
  {/if}
</PrivacyCurtain>
