import {
  type QueryClient,
  QueryObserver,
  type QueryObserverResult,
} from "@tanstack/svelte-query";
import { createContext, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";

import { isUncertainWrite } from "#lib/api/api-request-error.js";
import type {
  InboxNotification,
  NotificationPage,
  NotificationSource,
} from "#lib/api/notifications.js";
import { safeReadRetry } from "#lib/api/safe-read-retry.js";

export interface Notifications {
  readonly preview: boolean;
  readonly items: readonly InboxNotification[];
  readonly hasEmailWarning: boolean;
  readonly badgeCount: number;
  readonly loading: boolean;
  readonly loadError: boolean;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly loadMoreError: boolean;
  readonly markReadError: boolean;
  loadMore(): Promise<void>;
  retry(): Promise<void>;
  retryMarkRead(): Promise<void>;
}

type InboxOwner =
  | { preview: true; source: NotificationSource; userId: string | undefined }
  | { preview: false; source: NotificationSource; userId: string };

const [getNotifications, setNotifications] =
  createContext<() => Notifications | undefined>();
export { getNotifications };

function createInbox({
  queryClient,
  owner,
  reportSessionError,
}: {
  queryClient: QueryClient;
  owner: InboxOwner;
  reportSessionError: (cause: unknown) => void;
}) {
  const key = owner.preview
    ? ["notifications", "preview", owner.userId]
    : ["notifications", "account", owner.userId];
  const lifetime = new AbortController();
  const retired = () => lifetime.signal.aborted;
  const highlights = new SvelteSet<string>();
  let rows = $state.raw<readonly InboxNotification[]>([]);
  let headResult = $state.raw<QueryObserverResult<NotificationPage>>();
  const hasEmailWarning = $derived(
    !!headResult?.data?.stickyNotificationList.length,
  );
  let hasMore = $state(false);
  let pendingPage = $state.raw<{ coveredByMark: boolean }>();
  let loadMoreError = $state(false);
  let markReadError = $state(false);
  let open = false;
  let needsEntryMark = false;
  let lastMark: { newestSlugId: string | undefined } | undefined;
  let marking = $state(false);
  let headLength = $state(0);
  const unreadHead = $derived(
    rows.slice(0, headLength).filter((row) => !row.isRead),
  );
  const items = $derived(
    rows.map((row) =>
      row.isRead && highlights.has(row.slugId)
        ? { ...row, isRead: false }
        : row,
    ),
  );
  // Report a changed device even if TanStack has since cancelled this read
  // (for example, because the user closed the inbox during pagination).
  const fetchPage: NotificationSource["fetchPage"] = async (options) => {
    try {
      return await owner.source.fetchPage(options);
    } catch (error) {
      if (!retired()) reportSessionError(error);
      throw error;
    }
  };
  const head = new QueryObserver(queryClient, {
    queryKey: [...key, "head"],
    queryFn: ({ signal }) => fetchPage({ signal }),
    ...safeReadRetry,
    gcTime: 0,
    refetchInterval: (query) =>
      owner.preview || query.state.error ? false : 30_000,
    refetchOnReconnect: !owner.preview,
  });

  function receive({
    notificationList: incoming,
    hasMore: more,
  }: NotificationPage) {
    // An in-flight read can carry unread flags from before a confirmed write.
    const alreadyRead = new Set(
      rows.filter((row) => row.isRead).map((row) => row.slugId),
    );
    const next = incoming.map((row) =>
      !row.isRead && alreadyRead.has(row.slugId)
        ? { ...row, isRead: true }
        : row,
    );
    const end = next.at(-1)?.slugId;
    const overlap = rows.findIndex((row) => row.slugId === end);
    headLength = next.length;
    highlightUnread(next);
    // With no cursor overlap we cannot stitch pages without leaving a gap.
    if (!open || overlap < 0 || more === false) {
      hasMore = more ?? next.length > 0;
      loadMoreError = false;
      rows = next;
    } else {
      const headIds = new Set(next.map((row) => row.slugId));
      rows = [
        ...next,
        ...rows.slice(overlap + 1).filter((row) => !headIds.has(row.slugId)),
      ];
      if (more !== undefined && rows.length === headLength) hasMore = more;
    }
  }

  function highlightUnread(incoming: readonly InboxNotification[]) {
    if (open)
      for (const row of incoming) if (!row.isRead) highlights.add(row.slugId);
  }

  async function acknowledge() {
    if (
      !open ||
      document.visibilityState !== "visible" ||
      marking ||
      markReadError ||
      retired()
    )
      return;
    // Unseen older pages need a first acknowledgement, even for an all-read
    // head. Reopening the same confirmed head doesn't need a second bulk write.
    const newestSlugId = rows[0]?.slugId;
    if (needsEntryMark && lastMark)
      needsEntryMark = lastMark.newestSlugId !== newestSlugId;
    if (!needsEntryMark && !unreadHead.length) return;
    needsEntryMark = false;
    marking = true;
    const coveredHead = new Set(
      rows.slice(0, headLength).map((row) => row.slugId),
    );
    const unread = unreadHead;
    let confirmed = false;
    try {
      await owner.source.markAllRead({ signal: lifetime.signal });
      confirmed = true;
    } catch (error) {
      if (retired()) return;
      reportSessionError(error);
      if (isUncertainWrite(error)) {
        const check = await head.refetch();
        // An already-read head can't prove that an unseen older row changed.
        // In that case leave Retry to the user rather than replay the write.
        const read = new Set(
          check.data?.notificationList
            .filter((row) => row.isRead)
            .map((row) => row.slugId),
        );
        confirmed =
          check.isSuccess &&
          unread.length > 0 &&
          unread.every((row) => read.has(row.slugId));
      }
    } finally {
      marking = false;
    }
    if (retired()) return;
    markReadError = !confirmed;
    lastMark = confirmed ? { newestSlugId } : undefined;
    if (confirmed) {
      if (pendingPage) pendingPage.coveredByMark = true;
      rows = rows.map((row, index) =>
        !row.isRead && (coveredHead.has(row.slugId) || index >= headLength)
          ? { ...row, isRead: true }
          : row,
      );
      // Replace any head read started before confirmation. Its snapshots can
      // include previously unseen rows with stale unread flags.
      if (head.getCurrentResult().isFetching) {
        void head.refetch();
        return;
      }
      // Only a new visit or a new head received during this write can
      // require another mark. Scrolling never schedules mutations.
      void acknowledge();
    }
  }

  function start() {
    const unsubscribe = head.subscribe((result) => {
      if (retired() || result.isFetching) return;
      const previous = headResult?.data;
      headResult = result;
      if (result.isSuccess) {
        // TanStack shares unchanged lists. A focus or poll can still
        // acknowledge the visit without scanning the paginated history.
        if (
          previous?.notificationList !== result.data.notificationList ||
          previous.hasMore !== result.data.hasMore
        )
          receive(result.data);
        void acknowledge();
      }
    });
    return () => {
      lifetime.abort();
      unsubscribe();
      queryClient.removeQueries({ queryKey: key });
    };
  }

  function setOpen(next: boolean) {
    if (open === next) return;
    open = next;
    needsEntryMark = open;
    highlights.clear();
    if (open) {
      highlightUnread(rows);
      void head.refetch({ cancelRefetch: false });
    } else {
      queryClient.removeQueries({ queryKey: [...key, "older"] });
      pendingPage = undefined;
      loadMoreError = false;
      if (rows.length > headLength) {
        rows = rows.slice(0, headLength);
        hasMore = headLength > 0;
      }
    }
  }

  async function loadMore() {
    const cursor = rows.at(-1)?.slugId;
    if (!open || !cursor || !hasMore || pendingPage || retired()) return;
    const request = { coveredByMark: false };
    pendingPage = request;
    loadMoreError = false;
    try {
      const page = await queryClient.query({
        ...safeReadRetry,
        queryKey: [...key, "older", cursor],
        queryFn: ({ signal }) => fetchPage({ lastSlugId: cursor, signal }),
        gcTime: 0,
      });
      if (
        retired() ||
        pendingPage !== request ||
        rows.at(-1)?.slugId !== cursor
      )
        return;
      const loaded = new Set(rows.map((row) => row.slugId));
      const older = page.notificationList.filter(
        (row) => !loaded.has(row.slugId),
      );
      hasMore = page.hasMore ?? older.length > 0;
      highlightUnread(older);
      // A late page may retain this visit's highlights, but its unread
      // snapshot cannot undo a confirmed mark-all-read.
      rows = [
        ...rows,
        ...(!request.coveredByMark
          ? older
          : older.map((row) => (row.isRead ? row : { ...row, isRead: true }))),
      ];
    } catch {
      if (
        !retired() &&
        pendingPage === request &&
        rows.at(-1)?.slugId === cursor
      )
        loadMoreError = true;
    } finally {
      if (pendingPage === request) pendingPage = undefined;
    }
  }

  return {
    preview: owner.preview,
    start,
    setOpen,
    get items() {
      return items;
    },
    get badgeCount() {
      return (marking ? 0 : unreadHead.length) + Number(hasEmailWarning);
    },
    get hasEmailWarning() {
      return hasEmailWarning;
    },
    get loading() {
      return headResult === undefined;
    },
    get loadError() {
      return headResult?.isError ?? false;
    },
    get hasMore() {
      return hasMore;
    },
    get loadingMore() {
      return pendingPage !== undefined;
    },
    get loadMoreError() {
      return loadMoreError;
    },
    get markReadError() {
      return markReadError;
    },
    loadMore,
    async retry() {
      await head.refetch({ cancelRefetch: false });
    },
    async retryMarkRead() {
      if (!markReadError) return;
      markReadError = false;
      needsEntryMark = true;
      await acknowledge();
    },
  };
}

export function provideNotifications({
  queryClient,
  getOwner,
  isOpen,
  reportSessionError,
}: {
  queryClient: QueryClient;
  getOwner: () => InboxOwner | undefined;
  isOpen: () => boolean;
  reportSessionError: (cause: unknown) => void;
}) {
  const inbox = $derived.by(() => {
    const owner = getOwner();
    return owner && createInbox({ queryClient, owner, reportSessionError });
  });
  function observeAccount() {
    const current = inbox;
    return untrack(() => current?.start());
  }
  function observeVisit() {
    const current = inbox;
    const open = isOpen();
    untrack(() => current?.setOpen(open));
  }
  $effect(observeAccount);
  $effect(observeVisit);
  setNotifications(() => inbox);
  return function refreshPreview() {
    if (inbox?.preview) void inbox.retry();
  };
}
