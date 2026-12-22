<script lang="ts">
  import { onMount, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import type { Notifications } from "$state/agora/notifications.svelte.js";
  import NotificationItem from "$ui/agora/notification-item.svelte";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import NotificationExportDialog from "./notification-export-dialog.svelte";
  import {
    isExportNotification,
    presentNotification,
  } from "./notification-presentation.js";
  import { moderationReasons } from "./opinion-moderation.js";

  let { inbox }: { inbox: Notifications } = $props();
  const instance = $props.id();

  function plainTextExcerpt(item: Notifications["items"][number]) {
    if (item.type === "participant_moderation") {
      const reason = moderationReasons[item.reason]();
      return item.explanation ? `${reason}\n${item.explanation}` : reason;
    }
    return "conversationTitle" in item ? item.conversationTitle : undefined;
  }

  let opening = false;
  async function openExport({
    row,
    trigger,
  }: {
    row: string;
    trigger: HTMLElement;
  }) {
    if (opening) return;
    opening = true;
    try {
      // Capture the exact control even on browsers that don't focus pointer clicks.
      trigger.focus({ preventScroll: true });
      // Analysis can replace this entry with a different route. Kit shares
      // a navigation index across shallow entries, so Back after such a
      // replacement would change the URL without restoring the inbox route.
      const pane = trigger.closest("main");
      const top = pane?.scrollTop;
      const token = inbox.captureOpener(row);
      await goto(page.url.href, {
        reset: false,
        state: { ...page.state, notificationExport: token },
      });
      // The workspace resets its scroll pane on a new non-shallow entry.
      if (
        pane?.isConnected &&
        top !== undefined &&
        page.state.notificationExport === token
      )
        pane.scrollTop = top;
    } catch {
      showStatusToast({
        id: "notification-export",
        message: m.authoring_action_failed(),
      });
    } finally {
      opening = false;
    }
  }
  let canObserveEnd = $state(false);
  onMount(() => {
    canObserveEnd = typeof IntersectionObserver === "function";
  });
  const autoPage = $derived(
    canObserveEnd &&
      !inbox.loadError &&
      !inbox.loadMoreError &&
      !inbox.loadingMore,
  );

  const observeRow = $derived(createRowAttachment(inbox));

  function createRowAttachment(owner: Notifications) {
    const rows = new WeakMap<Element, string>();
    let observer: IntersectionObserver | undefined;

    return (slugId: string) => (row: HTMLLIElement) => {
      if (typeof IntersectionObserver !== "function") return;
      observer ??= new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio <= 0) continue;
            const visibleSlugId = rows.get(entry.target);
            if (visibleSlugId !== undefined) owner.refreshRow(visibleSlugId);
          }
        },
        { root: row.closest("main"), threshold: 0.001 },
      );
      rows.set(row, slugId);
      observer.observe(row);
      return () => {
        rows.delete(row);
        observer?.unobserve(row);
      };
    };
  }

  function observeEnd(pager: HTMLElement) {
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        // Tabbing to Load more must not remove or move the focused control.
        if (
          !active ||
          pager.contains(document.activeElement) ||
          !entries.some((entry) => entry.isIntersecting)
        )
          return;
        active = false;
        observer.disconnect();
        void inbox.loadMore();
      },
      { root: pager.closest("main"), rootMargin: "0px 0px 160px 0px" },
    );
    observer.observe(pager);
    return () => {
      active = false;
      observer.disconnect();
    };
  }

  async function loadManually(
    event: MouseEvent & { currentTarget: HTMLElement },
  ) {
    if (inbox.loadingMore) return;
    const button = event.currentTarget;
    const previousEnd =
      event.detail === 0
        ? button
            .closest("section")
            ?.querySelector<HTMLLIElement>("ol > li:last-child")
        : undefined;
    await inbox.loadMore();
    await tick();
    const focusStayed = button.isConnected
      ? document.activeElement === button
      : document.activeElement === document.body;
    if (!previousEnd?.isConnected || !focusStayed) return;
    const next = previousEnd.nextElementSibling;
    if (next instanceof HTMLElement) next.focus();
    else if (!inbox.hasMore) previousEnd.focus();
  }
</script>

{#snippet problem(
  id: string,
  message: string,
  loading: boolean,
  retry: () => Promise<void>,
)}
  <div
    class="
      flex flex-wrap items-center justify-between gap-2 rounded-lg border
      border-sky-lighter bg-sky-white px-4 py-2
    "
  >
    <p {id} role="alert" class="text-sm text-ink-dark">{message}</p>
    <Button
      variant="neutral"
      size="control"
      {loading}
      onclick={retry}
      aria-describedby={id}>{m.auth_retry()}</Button
    >
  </div>
{/snippet}

<section
  class="grid min-w-0 content-start gap-3"
  aria-label={m.app_nav_notifications()}
>
  {#if inbox.markReadError || inbox.retryingMarkRead}{@render problem(
      `${instance}-mark`,
      m.notification_mark_read_error(),
      inbox.retryingMarkRead,
      () => inbox.retryMarkRead(),
    )}{/if}
  {#if inbox.loadError || inbox.retrying}{@render problem(
      `${instance}-head`,
      m.notification_load_error(),
      inbox.retrying,
      () => inbox.retry(),
    )}{/if}
  {#if inbox.items.length}
    <ol
      class="
        divide-y divide-sky-lighter overflow-clip rounded-xl border
        border-sky-lighter
      "
    >
      {#each inbox.items as item (item.slugId)}
        <!-- Read acknowledgements and poll results can replace a row without
             changing its HTML. Only parse when the message itself changes. -->
        {@const message = "message" in item ? item.message : undefined}
        {@const excerpt =
          message !== undefined
            ? getProjectBodyExcerpt(message)
            : plainTextExcerpt(item)}
        {@const dialog = isExportNotification(item)
          ? {
              row: item.slugId,
              open: (trigger: HTMLElement) =>
                void openExport({ row: item.slugId, trigger }),
            }
          : undefined}
        <li
          {@attach observeRow(item.slugId)}
          data-notification-row={dialog ? undefined : item.slugId}
          tabindex="-1"
          class="
            focus-visible:outline-2 focus-visible:-outline-offset-2
            focus-visible:outline-primary-base
          "
        >
          <NotificationItem
            {...presentNotification(item)}
            {dialog}
            {excerpt}
            createdAt={item.createdAt}
            unread={!item.isRead}
          />
        </li>
      {/each}
    </ol>
  {:else if inbox.loading}
    <div
      role="status"
      class="grid gap-3 rounded-xl border border-sky-lighter bg-sky-white p-4"
    >
      <span class="sr-only">{m.notification_loading()}</span>
      {#each [1, 2, 3] as placeholder (placeholder)}
        <div class="flex items-start gap-3 py-2">
          <Skeleton class="size-9" />
          <div class="grid flex-1 gap-2"
            ><Skeleton class="w-2/3" /><Skeleton class="w-4/5" /></div
          >
        </div>
      {/each}
    </div>
  {:else if !inbox.loadError && !inbox.hasEmailWarning && !inbox.hasMore}
    <p
      role="status"
      class="
        rounded-xl border border-dashed border-sky-lighter py-12 text-center
        text-sm text-ink-light
      ">{m.notification_empty()}</p
    >
  {/if}
  {#if inbox.hasMore}
    <div class="relative min-h-px" {@attach autoPage ? observeEnd : undefined}>
      <div
        class={[
          "flex flex-wrap items-center justify-center gap-2 px-4 py-2",
          autoPage && "not-focus-within:sr-only",
        ]}
      >
        {#if inbox.loadMoreError}
          <p
            id={`${instance}-older`}
            role="alert"
            class="text-sm text-ink-dark"
          >
            {m.notification_more_error()}
          </p>
        {/if}
        <Button
          size="control"
          variant="neutral"
          loading={inbox.loadingMore}
          aria-live="polite"
          aria-describedby={inbox.loadMoreError
            ? `${instance}-older`
            : undefined}
          onclick={loadManually}
        >
          {#if inbox.loadingMore}
            {m.notification_loading()}
          {:else if inbox.loadMoreError}
            {m.auth_retry()}
          {:else}
            {m.explore_load_more()}
          {/if}
        </Button>
      </div>
    </div>
  {/if}
</section>
<NotificationExportDialog />
