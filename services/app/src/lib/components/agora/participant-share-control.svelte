<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { ParticipantDestination } from "$logic/agora/participant-paths.js";
  import ConversationActionMenu from "$ui/agora/conversation-action-menu.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import ParticipantLinkActions from "./participant-link-actions.svelte";

  let { destination }: { destination: ParticipantDestination | undefined } =
    $props();
</script>

<ConversationActionMenu
  label={m.project_detail_share()}
  disabled={destination === undefined}
>
  {#snippet trigger()}
    <Icon name="share" size={16} />
    <span class="@max-[18rem]/action-bar:sr-only"
      >{m.project_detail_share()}</span
    >
  {/snippet}
  {#snippet children(open, close)}
    {#if destination}
      <ParticipantLinkActions
        {destination}
        {open}
        source="participant"
        onclose={close}
      />
    {/if}
  {/snippet}
</ConversationActionMenu>
