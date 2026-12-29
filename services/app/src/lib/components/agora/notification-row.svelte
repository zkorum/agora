<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import {
    isExportNotification,
    type Notifications,
  } from "$state/agora/notifications.svelte.js";
  import NotificationItem from "$ui/agora/notification-item.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import { presentNotification } from "./notification-presentation.js";
  import { moderationReasons } from "./opinion-moderation.js";

  type Item = Notifications["items"][number];
  let {
    inbox,
    item,
    showProject = false,
    observeRow,
  }: {
    inbox: Notifications;
    item: Item;
    showProject?: boolean;
    observeRow: (
      slugId: string,
    ) => (row: HTMLLIElement) => (() => void) | undefined;
  } = $props();
  const source = $derived(inbox.sources.get(item.slugId));
  const pending = $derived(
    item.type === "activity_summary" && item.kind === "review",
  );
  const unread = $derived(!pending && !item.isRead);
  const excerpt = $derived.by(() => {
    if ("message" in item) return getProjectBodyExcerpt(item.message);
    const reason =
      item.type === "participant_moderation" && item.restriction !== "lifted"
        ? item.reason
        : item.type === "contribution_decision"
          ? item.target?.moderationReason
          : undefined;
    return reason && moderationReasons[reason]();
  });
  const dialog = $derived(
    isExportNotification(item)
      ? { row: item.slugId, open: openExport }
      : undefined,
  );
  let opening = false;
  async function openExport(trigger: HTMLElement) {
    if (opening) return;
    opening = true;
    try {
      trigger.focus({ preventScroll: true });
      const pane = trigger.closest("main");
      const top = pane?.scrollTop;
      const token = inbox.captureOpener(item.slugId);
      await goto(page.url.href, {
        reset: false,
        state: { ...page.state, notificationExport: token },
      });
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

  async function markRow() {
    const focused = document.activeElement;
    const row = focused?.closest<HTMLElement>("li[data-row]");
    await inbox.markRead(item);
    if (
      focused &&
      !focused.isConnected &&
      document.activeElement === document.body
    )
      row?.focus({ preventScroll: true });
  }
</script>

<li
  {@attach observeRow(item.slugId)}
  data-row={item.slugId}
  data-notification-row={dialog ? undefined : item.slugId}
  tabindex="-1"
  class="
    focus-visible:outline-2 focus-visible:-outline-offset-2
    focus-visible:outline-primary-base
  "
>
  <NotificationItem
    {...presentNotification({ item, source })}
    projectTitle={showProject && !inbox.scope
      ? source?.projectTitle
      : undefined}
    onread={unread ? markRow : undefined}
    marking={inbox.markingRow(item.slugId)}
    {dialog}
    {excerpt}
    createdAt={item.createdAt}
    {pending}
    {unread}
  />
</li>
