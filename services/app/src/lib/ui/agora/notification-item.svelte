<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    formatExactTime,
    formatRelativeTime,
  } from "$logic/shared/relative-time.js";
  import Button from "$ui/shared/button.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import { contentAuthorClock } from "./content-author-clock.js";
  import ContentAvatar from "./content-avatar.svelte";
  import ConversationBadge from "./conversation-badge.svelte";
  import type { NotificationItemProps } from "./view-types.js";

  let {
    title,
    linkLabel,
    projectTitle,
    organizationName,
    roleChange,
    pending,
    disclosure,
    conversation,
    href,
    dialog,
    leading,
    excerpt,
    detail,
    createdAt,
    unread,
    onread,
    marking,
  }: NotificationItemProps = $props();
  const timestamp = $derived(Date.parse(createdAt));
  const locale = $derived(getLocale());
  const exact = $derived(formatExactTime({ timestamp, locale }));
  const source = $derived(
    [organizationName, projectTitle, conversation?.title]
      .filter(Boolean)
      .join(" · "),
  );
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
      class={[
        "grid size-9 shrink-0 place-items-center rounded-xl",
        pending
          ? "bg-primary-lightest text-primary-base"
          : "bg-sky-lightest text-ink-light",
      ]}><Icon name={leading} size={20} /></span
    >
  {/if}
  <div class="grid min-w-0 flex-1 grid-cols-1 gap-1">
    <h3
      class="flex items-baseline gap-2 text-sm font-semibold wrap-anywhere"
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
        <Button
          variant="unstyled"
          {href}
          aria-label={linkLabel}
          onclick={onread}
          onauxclick={(event: MouseEvent) => {
            if (event.button === 1) onread?.();
          }}
          class="
            min-w-0 rounded-sm text-start font-semibold wrap-anywhere
            after:absolute after:inset-0
            hover:underline
            focus-visible:outline-2 focus-visible:outline-primary-base
          ">{title}</Button
        >
      {:else if disclosure}
        <Button
          variant="unstyled"
          aria-expanded={disclosure.expanded}
          onclick={disclosure.toggle}
          class="
            cursor-pointer rounded-sm text-start font-semibold wrap-anywhere
            after:absolute after:inset-0
            hover:underline
            focus-visible:outline-2 focus-visible:outline-primary-base
          ">{title}</Button
        >
      {:else if dialog}
        <Button
          variant="unstyled"
          data-notification-row={dialog.row}
          aria-haspopup="dialog"
          onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
            dialog.open(event.currentTarget);
            onread?.();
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
    </h3>
    {#if excerpt}
      <ExpandableText class="text-sm text-ink-dark" text={excerpt} lines={3} />
    {/if}
    {#if detail}
      <p class="truncate text-sm text-ink-light" title={detail}>{detail}</p>
    {/if}
    {#if roleChange}
      <p class="flex flex-wrap items-center gap-1 text-sm text-ink-light">
        <bdi>{roleChange.previous}</bdi>
        {getTextDirection() === "rtl" ? "←" : "→"}
        <bdi>{roleChange.current}</bdi>
      </p>
    {/if}
    <div class="flex min-w-0 items-center gap-1 text-xs text-ink-light">
      {#if source}
        {#if conversation?.kind}<ConversationBadge
            kind={conversation.kind}
            method={conversation.method}
            variant="inline"
          />{/if}
        <span class="min-w-0 truncate" dir="auto" title={source}>
          {source}
        </span>
        <span class="shrink-0" aria-hidden="true">·</span>
      {/if}
      <time
        class={[
          "shrink-0 wrap-anywhere",
          source ? "max-w-[calc(100%-3rem)]" : "max-w-full",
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
  {#if pending && (href ?? disclosure)}
    <span
      class={[
        "size-4 shrink-0 self-center text-ink-light",
        disclosure?.expanded
          ? "icon-[lucide--chevron-down]"
          : `
            icon-[lucide--chevron-right]
            rtl:rotate-180
          `,
      ]}
      aria-hidden="true"
    ></span>
  {/if}
  {#if unread && onread}
    <Button
      variant="ghost"
      size="icon"
      class="relative z-10 -me-2 -mt-2"
      aria-label={m.notification_mark_one()}
      title={m.notification_mark_one()}
      loading={marking}
      onclick={onread}
    >
      <Icon name="check" size={20} />
    </Button>
  {/if}
</article>
