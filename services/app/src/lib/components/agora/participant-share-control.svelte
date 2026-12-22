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
  import { dismissProjectShareChanged } from "./project-share-notice.js";

  let props: { compact?: boolean; title?: string } & (
    | {
        conversationSlugId: string;
        publicSlug?: string;
        projectAddress?: never;
      }
    | {
        projectAddress: string;
        conversationSlugId?: never;
        publicSlug?: never;
      }
  ) = $props();
  let triggerRef = $state.raw<HTMLButtonElement | null>(null);
  let menuOpen = $state(false);
  let dialog = $state<"qr-pending" | "qr" | "embed">();
  function setMenuOpen(next: boolean) {
    menuOpen = next;
    if (!next || props.projectAddress === undefined) return;
    if (dialog === "qr-pending") dialog = undefined;
    dismissProjectShareChanged();
  }
  function showProjectQrFor(link: string) {
    return () => {
      if (dialog === "qr-pending")
        dialog = link === shareUrl ? "qr" : undefined;
    };
  }
  export function isOpen() {
    return menuOpen || dialog !== undefined;
  }
  export function isFocused() {
    return triggerRef === document.activeElement;
  }
  export function focus() {
    triggerRef?.focus({ preventScroll: true });
  }

  const projectOverview = $derived(
    props.projectAddress !== undefined && !props.compact,
  );
  const shareUrl = $derived(
    browser && props.projectAddress !== undefined
      ? new URL(participantProjectHref(props.projectAddress), location.origin)
          .href
      : browser && props.conversationSlugId !== undefined
        ? new URL(
            participantConversationHref({
              conversationSlugId: props.conversationSlugId,
              publicSlug: props.publicSlug,
            }),
            location.origin,
          ).href
        : undefined,
  );
</script>

<ConversationActionMenu
  bind:triggerRef
  onOpenChange={setMenuOpen}
  label={m.project_detail_share()}
  outlined={projectOverview}
  disabled={!shareUrl}
>
  {#snippet trigger()}
    {#if projectOverview}
      <Icon name="share" size={18} />
      {m.project_detail_share()}
    {:else if props.compact}
      <span class="grid size-11 place-items-center"
        ><Icon name="share" size={18} /></span
      >
      <span class="sr-only">{m.project_detail_share()}</span>
    {:else}
      <span
        class="
          grid place-items-center
          @max-[18rem]/action-bar:-mx-2.5 @max-[18rem]/action-bar:h-11
          @max-[18rem]/action-bar:w-9
        "><Icon name="share" size={16} /></span
      >
      <span
        class="
          @max-[18rem]/action-bar:sr-only
          @max-[7.5rem]/share:sr-only
        ">{m.project_detail_share()}</span
      >
    {/if}
  {/snippet}
  {#snippet children(open: boolean, close: CloseActionMenu)}
    {#if shareUrl}
      <div class="grid gap-0.5">
        {#key shareUrl}
          <ParticipantShareActions
            url={shareUrl}
            title={props.title}
            {open}
            variant="participant"
            onclose={close}
            onqrpending={props.projectAddress !== undefined
              ? () => (dialog = "qr-pending")
              : undefined}
            onqr={props.projectAddress !== undefined
              ? showProjectQrFor(shareUrl)
              : () => (dialog = "qr")}
            onembed={props.conversationSlugId
              ? () => (dialog = "embed")
              : undefined}
          />
        {/key}
      </div>
    {/if}
  {/snippet}
</ConversationActionMenu>

{#if dialog === "embed" && props.conversationSlugId}
  <EmbedDialog
    conversationSlugId={props.conversationSlugId}
    publicSlug={props.publicSlug}
    bind:open={
      () => dialog === "embed", (next) => (dialog = next ? "embed" : undefined)
    }
  />
{:else if dialog === "qr" && shareUrl}
  {#key shareUrl}
    <ParticipantShareActions
      variant="qr"
      url={shareUrl}
      open
      onclose={() => (dialog = undefined)}
    />
  {/key}
{/if}
