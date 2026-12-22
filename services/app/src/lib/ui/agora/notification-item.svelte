<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    formatExactTime,
    formatRelativeTime,
  } from "$logic/shared/relative-time.js";
  import Button from "$ui/shared/button.svelte";
  import CollectionPrimaryLink from "$ui/shared/collection-primary-link.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import { contentAuthorClock } from "./content-author-clock.js";
  import ContentAvatar from "./content-avatar.svelte";
  import ConversationBadge from "./conversation-badge.svelte";
  import type { NotificationItemProps } from "./view-types.js";

  let {
    title,
    linkLabel,
    conversation,
    href,
    dialog,
    leading,
    excerpt,
    detail,
    createdAt,
    unread,
  }: NotificationItemProps = $props();
  const timestamp = $derived(Date.parse(createdAt));
  const locale = $derived(getLocale());
  const exact = $derived(formatExactTime({ timestamp, locale }));
</script>

<article
  class={[
    "relative flex items-start gap-3 p-4 text-start text-ink-dark",
    unread ? "bg-surface-unread" : "bg-sky-white",
  ]}
>
  {#if typeof leading !== "string"}
    <ContentAvatar seed={leading.username} />
  {:else}
    <span
      class="
        grid size-9 shrink-0 place-items-center rounded-xl bg-sky-lightest
        text-ink-light
      "><Icon name={leading} size={20} /></span
    >
  {/if}
  <div class="grid min-w-0 flex-1 grid-cols-1 gap-1">
    <h2
      class="flex items-baseline gap-2 text-base font-semibold wrap-anywhere"
      title={href || dialog ? conversation?.title : undefined}
    >
      {#if unread}
        <span
          class="size-2 shrink-0 self-center rounded-full bg-primary-base"
          aria-hidden="true"
        ></span>
        <span class="sr-only">{m.notification_unread()}</span>
      {/if}
      {#if href}
        <CollectionPrimaryLink {href} label={linkLabel}
          >{title}</CollectionPrimaryLink
        >
      {:else if dialog}
        <Button
          variant="unstyled"
          data-notification-row={dialog.row}
          aria-haspopup="dialog"
          onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
            dialog.open(event.currentTarget);
          }}
          class="
            cursor-pointer rounded-sm text-start font-semibold wrap-anywhere
            after:absolute after:inset-0
            hover:underline
            focus-visible:outline-2 focus-visible:outline-primary-base
          ">{title}</Button
        >
      {:else}
        {title}
      {/if}
    </h2>
    {#if excerpt}
      <ExpandableText class="text-sm text-ink-dark" text={excerpt} lines={3} />
    {/if}
    {#if detail}
      <p class="text-sm wrap-anywhere text-ink-light">{detail}</p>
    {/if}
    <div class="flex min-w-0 items-center gap-1 text-xs text-ink-light">
      {#if conversation}
        <ConversationBadge kind={conversation.kind} variant="inline" />
        <span class="min-w-0 truncate" dir="auto" title={conversation.title}>
          {conversation.title}
        </span>
        <span class="shrink-0" aria-hidden="true">·</span>
      {/if}
      <time
        class={[
          "shrink-0 wrap-anywhere",
          conversation ? "max-w-[calc(100%-3rem)]" : "max-w-full",
        ]}
        datetime={createdAt}
        title={$contentAuthorClock === undefined ? createdAt : exact}
      >
        {$contentAuthorClock === undefined
          ? createdAt
          : formatRelativeTime({
              timestamp,
              locale,
              now: Math.max(timestamp, $contentAuthorClock),
            })}
      </time>
    </div>
  </div>
</article>
