<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";
  import {
    participantConversationHref,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import ConversationActionMenu from "$ui/agora/conversation-action-menu.svelte";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import Icon from "$ui/shared/icon.svelte";

  import EmbedDialog from "./embed-dialog.svelte";
  import ParticipantShareActions from "./participant-share-actions.svelte";

  let props: { compact?: boolean; title?: string } & (
    | {
        conversationSlugId: string;
        projectAddress?: never;
      }
    | {
        projectAddress: string;
        conversationSlugId?: never;
      }
  ) = $props();
  let dialog = $state<"qr" | "embed">();
  const standaloneUrl = $derived(
    browser && props.projectAddress !== undefined
      ? new URL(participantProjectHref(props.projectAddress), location.origin)
          .href
      : browser && props.conversationSlugId !== undefined
        ? new URL(
            participantConversationHref({
              conversationSlugId: props.conversationSlugId,
            }),
            location.origin,
          ).href
        : undefined,
  );
</script>

<ConversationActionMenu
  label={m.project_detail_share()}
  disabled={!standaloneUrl}
>
  {#snippet trigger()}
    {#if props.compact}
      <span class="grid size-11 place-items-center"
        ><Icon name="share" size={18} /></span
      >
    {:else}
      <span
        class="
          grid place-items-center
          @max-[18rem]/action-bar:-mx-2.5 @max-[18rem]/action-bar:h-11
          @max-[18rem]/action-bar:w-9
        "><Icon name="share" size={16} /></span
      >
    {/if}
    <span
      class={props.compact
        ? "sr-only"
        : `
          @max-[18rem]/action-bar:sr-only
          @max-[7.5rem]/share:sr-only
        `}>{m.project_detail_share()}</span
    >
  {/snippet}
  {#snippet children(open: boolean, close: CloseActionMenu)}
    {#if standaloneUrl}
      <div class="grid gap-0.5">
        {#key standaloneUrl}
          <ParticipantShareActions
            url={standaloneUrl}
            title={props.title}
            {open}
            variant="participant"
            onclose={close}
            onqr={() => (dialog = "qr")}
            onembed={props.conversationSlugId
              ? () => (dialog = "embed")
              : undefined}
          />
        {/key}
      </div>
    {/if}
  {/snippet}
</ConversationActionMenu>

<!-- The menu restores focus to Share before mounting the chosen dialog. -->
{#if dialog === "embed" && props.conversationSlugId}
  <EmbedDialog
    conversationSlugId={props.conversationSlugId}
    bind:open={
      () => dialog === "embed", (next) => (dialog = next ? "embed" : undefined)
    }
  />
{:else if dialog === "qr" && standaloneUrl}
  <ParticipantShareActions
    variant="qr"
    url={standaloneUrl}
    open
    onclose={() => (dialog = undefined)}
  />
{/if}
