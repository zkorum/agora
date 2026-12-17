<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import PrivacyCurtain from "$ui/shared/privacy-curtain.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  let { failed, retry }: { failed: boolean; retry: () => Promise<void> } =
    $props();
  let retrying = $state(false);
  async function check() {
    if (retrying) return;
    retrying = true;
    try {
      await retry();
    } finally {
      retrying = false;
    }
  }
  const statusId = $props.id();
</script>

<PrivacyCurtain labelledBy={statusId}>
  <p id={statusId} role="status" class="flex items-center gap-2">
    {#if !failed && !retrying}<Spinner />{/if}
    {failed && !retrying ? m.auth_session_error() : m.auth_session_checking()}
  </p>
  {#if failed || retrying}
    <Button loading={retrying} onclick={check}>{m.auth_retry()}</Button>
  {/if}
</PrivacyCurtain>
