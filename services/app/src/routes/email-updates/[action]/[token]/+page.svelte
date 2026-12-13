<script lang="ts">
  import { page } from "$app/state";
  import EmailRecipientAction from "$components/email-recipient-action.svelte";
</script>

{#key page.url.pathname}
  {#if page.params.action && page.params.token}
    <EmailRecipientAction
      action={page.params.action}
      token={page.params.token}
    />
  {/if}
{/key}
