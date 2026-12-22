<script lang="ts">
  import StandaloneConversationPage from "$components/agora/standalone-conversation-page.svelte";

  import type { PageProps } from "./$types.js";

  let { data, params }: PageProps = $props();
</script>

{#key `${data.locale}/${params.conversationSlugId}`}
  <StandaloneConversationPage
    conversationSlugId={params.conversationSlugId}
    locale={data.locale}
    initial={data.initial}
    embedded
  />
{/key}
