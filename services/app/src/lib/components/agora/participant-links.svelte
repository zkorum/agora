<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import {
    participantConversationHref,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import { projectInvitationAddress } from "$logic/agora/project-publication.js";

  import SettingsLink from "./settings-link.svelte";

  let {
    projectSlugId,
    publicSlug,
    conversationSlugId,
  }: {
    projectSlugId: string;
    publicSlug?: string;
    conversationSlugId?: string;
  } = $props();
</script>

<ul class="grid min-w-0 gap-4">
  <li>
    <SettingsLink
      label={m.project_address_permanent()}
      href={conversationSlugId
        ? participantConversationHref({ conversationSlugId })
        : participantProjectHref(projectInvitationAddress(projectSlugId))}
    />
  </li>
  {#if publicSlug}
    <li>
      <SettingsLink
        label={m.project_address_custom()}
        href={conversationSlugId
          ? participantConversationHref({ conversationSlugId, publicSlug })
          : participantProjectHref(publicSlug)}
      />
    </li>
  {/if}
</ul>
