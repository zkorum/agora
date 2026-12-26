<script lang="ts">
  import UseCasePage from "$components/landing/use-case-page.svelte";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";

  import type { PageProps } from "./$types.js";

  let { data }: PageProps = $props();
</script>

<UseCasePage useCase={data.useCase}>
  {#snippet conversationBadge(kind)}<ConversationBadge
      {kind}
      variant="guidance"
    />{/snippet}
</UseCasePage>
