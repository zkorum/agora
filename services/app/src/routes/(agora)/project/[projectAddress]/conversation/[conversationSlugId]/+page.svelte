<script lang="ts">
  import StandaloneConversationPage from "$components/agora/standalone-conversation-page.svelte";

  import type { PageProps } from "./$types.js";
  let { params, data }: PageProps = $props();
</script>

{#key `${data.locale}/${params.projectAddress}/${params.conversationSlugId}`}
  <StandaloneConversationPage
    conversationSlugId={params.conversationSlugId}
    publicSlug={params.projectAddress}
    locale={data.locale}
    initial={data.initial}
  />
{/key}
