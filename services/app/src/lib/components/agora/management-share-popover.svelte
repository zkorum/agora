<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { afterNavigate } from "$app/navigation";
  import {
    participantConversationHref,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Popover from "$ui/shared/popover.svelte";

  import EmbedDialog from "./embed-dialog.svelte";
  import ParticipantShareActions from "./participant-share-actions.svelte";

  let {
    destination,
    title,
    open = $bindable(false),
    triggerRef = $bindable(null),
    onopen,
    children,
  }: {
    destination:
      | { kind: "project"; address?: string; publishing: boolean }
      | {
          kind: "activity";
          conversationSlugId: string;
          status: "open" | "closed" | "unknown";
        };
    title: string;
    open?: boolean;
    triggerRef?: HTMLButtonElement | null;
    onopen?: () => void;
    children: Snippet<[links: Snippet, close: CloseActionMenu]>;
  } = $props();
  const id = $props.id();
  const status = $derived(
    destination.kind === "activity" ? destination.status : undefined,
  );
  const description = $derived(
    status === "open"
      ? m.conversation_status_open()
      : status === "closed"
        ? m.conversation_status_closed()
        : status === "unknown"
          ? m.project_create_check_again()
          : undefined,
  );
  // Management, preview and project invitation addresses must never leak into
  // an activity link, including when sharing from Analysis or Moderation.
  const href = $derived(
    destination.kind === "activity"
      ? participantConversationHref({
          conversationSlugId: destination.conversationSlugId,
        })
      : destination.address && participantProjectHref(destination.address),
  );
  const url = $derived(
    browser && href ? new URL(href, location.origin).href : undefined,
  );
  let qrUrl = $state<string>();
  let embed = $state(false);
  let afterClose: (() => void) | undefined;

  function close(next?: () => void) {
    afterClose = next;
    open = false;
  }
  function onCloseAutoFocus(event: Event) {
    const next = afterClose;
    afterClose = undefined;
    if (!triggerRef?.isConnected || open) return;
    event.preventDefault();
    triggerRef.focus({ preventScroll: true });
    next?.();
  }
  afterNavigate(() => {
    close();
    qrUrl = undefined;
    embed = false;
  });
</script>

{#snippet links()}
  {#if href && url}
    {#key url}
      <ParticipantShareActions
        variant="workspace"
        {title}
        {url}
        {open}
        onclose={close}
        onqr={() => (qrUrl = url)}
        onembed={destination.kind === "activity"
          ? () => (embed = true)
          : undefined}
      />
    {/key}
    <Button
      {href}
      target="_blank"
      rel="noopener noreferrer"
      variant="quiet"
      size="control"
      class="min-h-10 w-full justify-start px-2 text-start whitespace-normal"
    >
      <span
        class="icon-[lucide--external-link] size-5 shrink-0 text-ink-light"
        aria-hidden="true"
      ></span>
      {m.project_workspace_view_live_page()}
    </Button>
  {/if}
{/snippet}

<Popover
  label={destination.kind === "project"
    ? m.project_workspace_share_title()
    : m.project_detail_share()}
  bind:open
  bind:triggerRef
  triggerProps={{
    "aria-label": m.project_detail_share(),
    "aria-describedby": description ? id : undefined,
    title: description
      ? `${m.project_detail_share()} · ${description}`
      : m.project_detail_share(),
    class: "shrink-0 max-sm:gap-1 max-sm:px-2.5",
  }}
  onOpenChange={(next) => {
    if (!next) return;
    afterClose = undefined;
    onopen?.();
    triggerRef?.focus({ preventScroll: true });
  }}
  contentProps={{
    dir: getTextDirection(),
    class:
      destination.kind === "project" && destination.publishing
        ? "w-84"
        : "w-66",
    onCloseAutoFocus,
  }}
>
  {#snippet trigger()}
    <Icon name="link" />
    <span class="max-sm:sr-only">{m.project_detail_share()}</span>
    {#if description}
      <span {id} class="sr-only">{description}</span>
      <span
        aria-hidden="true"
        class={[
          "size-1.5 rounded-full",
          status === "open"
            ? "bg-green-base"
            : status === "closed"
              ? "bg-red-base"
              : "bg-ink-light",
        ]}
      ></span>
    {/if}
  {/snippet}
  {@render children(links, close)}
</Popover>

{#if qrUrl}
  <ParticipantShareActions
    variant="qr"
    url={qrUrl}
    open
    onclose={() => (qrUrl = undefined)}
  />
{:else if embed && destination.kind === "activity"}
  <EmbedDialog
    conversationSlugId={destination.conversationSlugId}
    bind:open={embed}
  />
{/if}
