<script lang="ts">
  import PrioritizationExamples from "$components/agora/prioritization-examples.svelte";
  import LandingPage from "$components/landing/landing-page.svelte";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
</script>

<LandingPage>
  {#snippet conversationBadge(kind)}<ConversationBadge
      {kind}
      variant="guidance"
    />{/snippet}
  {#snippet prioritizationExamples()}<PrioritizationExamples />{/snippet}
</LandingPage>
