<script lang="ts">
  import { type Snippet, untrack } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { afterNavigate } from "$app/navigation";
  import { navigating } from "$app/state";
  import {
    participantConversationHref,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import ActionMenuIntroduction from "$ui/agora/action-menu-introduction.svelte";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import Icon from "$ui/shared/icon.svelte";
  import Popover from "$ui/shared/popover.svelte";

  import EmbedDialog from "./embed-dialog.svelte";
  import ManagementLivePageLink from "./management-live-page-link.svelte";
  import ParticipantShareActions from "./participant-share-actions.svelte";
  import {
    dismissProjectShareChanged,
    notifyProjectShareChanged,
    projectShareInvitation,
  } from "./project-share-notice.js";

  let {
    destination,
    title,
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
  const invitation = $derived(
    destination.kind === "project" && !destination.publishing
      ? projectShareInvitation(destination.address)
      : undefined,
  );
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
  let open = $state(false);
  let qr = $state.raw<{ url: string; pending: boolean }>();
  let embed = $state(false);
  let afterClose: (() => void) | undefined;
  let sharedProjectUrl: string | undefined;

  export function activeSurface(): "menu" | "qr" | undefined {
    return open ? "menu" : qr ? "qr" : undefined;
  }

  function close(next?: () => void) {
    afterClose = next;
    open = false;
  }
  function retireStaleProjectShare() {
    if (destination.kind !== "project") return;
    const sharing = open && !destination.publishing;
    const staleMenu =
      sharing && sharedProjectUrl !== undefined && sharedProjectUrl !== url;
    const staleQr = qr !== undefined && qr.url !== url;
    sharedProjectUrl = sharing ? url : undefined;
    if (staleMenu) close();
    if (staleQr) qr = undefined;
    if ((staleMenu || staleQr) && !destination.publishing && !navigating.to)
      untrack(notifyProjectShareChanged);
  }
  $effect.pre(retireStaleProjectShare);

  function prepareQr() {
    if (url) qr = { url, pending: true };
  }
  function showQr() {
    if (qr?.pending && qr.url === url) qr = { url, pending: false };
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
    qr = undefined;
    embed = false;
  });
</script>

{#snippet links()}
  {#if href && url}
    {#if invitation}
      <ActionMenuIntroduction {id} {...invitation} />
    {/if}
    {#key url}
      <ParticipantShareActions
        variant={destination.kind === "project" ? "participant" : "workspace"}
        {title}
        {url}
        {open}
        onclose={close}
        onqrpending={prepareQr}
        onqr={showQr}
        onembed={destination.kind === "activity"
          ? () => (embed = true)
          : undefined}
      />
    {/key}
    <ManagementLivePageLink
      {href}
      class="min-h-10 w-full justify-start px-2 text-start whitespace-normal"
      iconClass="size-5 shrink-0 text-ink-light"
    />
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
    if (qr?.pending) qr = undefined;
    if (destination.kind === "project") dismissProjectShareChanged();
    onopen?.();
    triggerRef?.focus({ preventScroll: true });
  }}
  contentProps={{
    dir: getTextDirection(),
    "aria-describedby": invitation ? `${id}-description` : undefined,
    class:
      destination.kind === "project" && destination.publishing
        ? "w-84"
        : invitation
          ? "w-78"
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

{#if qr && !qr.pending}
  <ParticipantShareActions
    variant="qr"
    url={qr.url}
    open
    onclose={() => (qr = undefined)}
  />
{:else if embed && destination.kind === "activity"}
  <EmbedDialog
    conversationSlugId={destination.conversationSlugId}
    bind:open={embed}
  />
{/if}
