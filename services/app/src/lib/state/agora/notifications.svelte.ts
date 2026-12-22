import {
  type QueryClient,
  QueryObserver,
  type QueryObserverResult,
} from "@tanstack/svelte-query";
import { createContext, untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { hasHttpStatus, isUncertainWrite } from "#lib/api/api-request-error.js";
import { boundedRead } from "#lib/api/create-api-client.js";
import type { Client } from "#lib/api/generated/client/index.js";
import {
  postApiV1NotificationInbox,
  postApiV1NotificationInboxMarkAllRead,
} from "#lib/api/generated/sdk.gen.js";
import type { PostApiV1NotificationInboxResponse as NotificationPage } from "#lib/api/generated/types.gen.js";
import { watchNotificationStream } from "#lib/api/notification-stream.js";
import { safeReadRetry } from "#lib/api/safe-read-retry.js";

type InboxNotification = NotificationPage["notificationList"][number];

export interface Notifications {
  readonly items: readonly InboxNotification[];
  readonly hasEmailWarning: boolean;
  readonly badgeCount: number;
  readonly loading: boolean;
  readonly loadError: boolean;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly loadMoreError: boolean;
  readonly markReadError: boolean;
  captureOpener(row: string): string;
  resolveOpener(token: string): string | undefined;
  loadMore(): Promise<void>;
  retry(): Promise<void>;
  retryMarkRead(): Promise<void>;
}

interface InboxOwner {
  client: Client;
  userId: string;
}

type HeadPage = NotificationPage & { denied?: true };
const deniedPage: HeadPage = {
  notificationList: [],
  stickyNotificationList: [],
  denied: true,
};

function isInboxDenied(error: unknown) {
  return hasHttpStatus(error, [401, 403]);
}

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
  const key = ["notifications", "account", owner.userId];
  const lifetime = new AbortController();
  const retired = () => lifetime.signal.aborted;
  const highlights = new SvelteSet<string>();
  // Activity navigation remounts the workspace. Keep private row IDs in the
  // account's inbox and only opaque tokens in Kit's persisted snapshots.
  const openers = new SvelteMap<string, string>();
  let rows = $state.raw<readonly InboxNotification[]>([]);
  let headResult = $state.raw<QueryObserverResult<HeadPage>>();
  const hasEmailWarning = $derived(
    !!headResult?.data?.stickyNotificationList.length,
  );
  const headDenied = () => headResult?.data?.denied === true;
  let nextCursor = $state<string>();
  const loadedCursors = new SvelteSet<string>();
  let pendingPage = $state.raw<{ coveredByMark: boolean }>();
  let olderReadError = $state<"more" | "refresh">();
  let markReadError = $state(false);
  let open = false;
  let visit = 0;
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
  function fetchPage({
    lastSlugId,
    signal,
  }: {
    lastSlugId?: string;
    signal: AbortSignal;
  }) {
    return boundedRead({
      client: owner.client,
      signal,
      read: async (options) => {
        try {
          const { data } = await postApiV1NotificationInbox({
            ...options,
            body: { lastSlugId },
          });
          return data;
        } catch (error) {
          if (!retired()) reportSessionError(error);
          throw error;
        }
      },
    });
  }
  let streamReady: Promise<void>;
  const head = new QueryObserver(queryClient, {
    queryKey: [...key, "head"],
    async queryFn({ signal }): Promise<HeadPage> {
      try {
        await streamReady;
        return await fetchPage({ signal });
      } catch (error) {
        if (isInboxDenied(error)) return deniedPage;
        throw error;
      }
    },
    ...safeReadRetry,
    gcTime: 0,
    refetchInterval: (query) =>
      query.state.error || query.state.data?.denied ? false : 30_000,
    refetchOnReconnect: true,
  });

  function receive({
    notificationList: incoming,
    nextCursor: continuation,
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
    const previousEnd = rows[headLength - 1]?.slugId;
    const end = next.at(-1)?.slugId;
    const overlap = rows.findIndex((row) => row.slugId === end);
    headLength = next.length;
    highlightUnread(next);
    // With no cursor overlap we cannot stitch pages without leaving a gap.
    if (overlap < 0 || continuation === undefined) {
      loadedCursors.clear();
      nextCursor = continuation;
      olderReadError = undefined;
      rows = next;
    } else {
      const headIds = new Set(next.map((row) => row.slugId));
      rows = [
        ...next,
        ...rows.slice(overlap + 1).filter((row) => !headIds.has(row.slugId)),
      ];
      if (
        loadedCursors.size === 0 ||
        (rows.length === headLength && previousEnd !== end)
      )
        nextCursor = continuation;
    }
  }

  function clearDenied() {
    rows = [];
    headLength = 0;
    nextCursor = undefined;
    loadedCursors.clear();
    highlights.clear();
    pendingPage = undefined;
    lastMark = undefined;
    markReadError = false;
    olderReadError = undefined;
    needsEntryMark = open;
  }

  function recordInboxDenial() {
    void queryClient.cancelQueries(
      { queryKey: [...key, "head"] },
      { revert: false },
    );
    queryClient.setQueryData([...key, "head"], deniedPage);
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
      headDenied() ||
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
      await postApiV1NotificationInboxMarkAllRead({
        client: owner.client,
        signal: lifetime.signal,
        throwOnError: true,
      });
      confirmed = true;
    } catch (error) {
      if (retired()) return;
      reportSessionError(error);
      if (isInboxDenied(error)) {
        recordInboxDenial();
        return;
      }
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
    if (retired() || headDenied()) return;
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
    streamReady = watchNotificationStream({
      client: owner.client,
      signal: lifetime.signal,
      async refresh() {
        if (retired()) return;
        const joinedRead = head.getCurrentResult().isFetching;
        await head.refetch({ cancelRefetch: false });
        if (joinedRead && !retired())
          await head.refetch({ cancelRefetch: false });
      },
    });
    const unsubscribe = head.subscribe((result) => {
      if (retired()) return;
      if (result.data?.denied) {
        headResult = result;
        clearDenied();
        return;
      }
      if (result.isFetching) return;
      const previous = headResult?.data;
      headResult = result;
      if (result.isSuccess) {
        if (
          previous?.notificationList !== result.data.notificationList ||
          previous.nextCursor !== result.data.nextCursor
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
    visit++;
    needsEntryMark = open;
    highlights.clear();
    if (open) {
      highlightUnread(rows);
      void head.refetch({ cancelRefetch: false });
      void refreshOlderRows();
    } else {
      queryClient.removeQueries({ queryKey: [...key, "older"] });
      pendingPage = undefined;
      olderReadError = undefined;
    }
  }

  function readOlderPage(cursor: string) {
    return queryClient.query({
      ...safeReadRetry,
      queryKey: [...key, "older", cursor],
      queryFn: ({ signal }) => fetchPage({ lastSlugId: cursor, signal }),
      gcTime: 0,
    });
  }

  async function refreshOlderRows() {
    const activeVisit = visit;
    olderReadError = undefined;
    for (const cursor of [...loadedCursors]) {
      if (!open || retired() || !loadedCursors.has(cursor)) return;
      try {
        const page = await readOlderPage(cursor);
        if (visit !== activeVisit || retired() || !loadedCursors.has(cursor))
          return;
        const updated = new Map(
          page.notificationList.map((item) => [item.slugId, item]),
        );
        rows = rows.map((row, index) => {
          const item =
            index >= headLength ? updated.get(row.slugId) : undefined;
          return item ? { ...item, isRead: row.isRead || item.isRead } : row;
        });
      } catch (error) {
        if (visit !== activeVisit || retired()) return;
        if (isInboxDenied(error)) {
          recordInboxDenial();
          return;
        }
        olderReadError = "refresh";
        return;
      }
    }
  }

  async function loadMore() {
    const cursor = nextCursor;
    if (!open || pendingPage || retired()) return;
    if (olderReadError === "refresh") {
      await refreshOlderRows();
      return;
    }
    if (!cursor) return;
    const request = { coveredByMark: false };
    pendingPage = request;
    olderReadError = undefined;
    try {
      const page = await readOlderPage(cursor);
      if (retired() || pendingPage !== request || nextCursor !== cursor) return;
      const loaded = new Set(rows.map((row) => row.slugId));
      const older = page.notificationList.filter(
        (row) => !loaded.has(row.slugId),
      );
      loadedCursors.add(cursor);
      nextCursor = page.nextCursor;
      highlightUnread(older);
      // A late page may retain this visit's highlights, but its unread
      // snapshot cannot undo a confirmed mark-all-read.
      rows = [
        ...rows,
        ...(!request.coveredByMark
          ? older
          : older.map((row) => (row.isRead ? row : { ...row, isRead: true }))),
      ];
    } catch (error) {
      if (!retired() && pendingPage === request && nextCursor === cursor) {
        if (isInboxDenied(error)) recordInboxDenial();
        else olderReadError = "more";
      }
    } finally {
      if (pendingPage === request) pendingPage = undefined;
    }
  }

  return {
    start,
    setOpen,
    captureOpener(row: string) {
      const token = crypto.randomUUID();
      openers.set(token, row);
      return token;
    },
    resolveOpener(token: string) {
      return openers.get(token);
    },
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
      return headDenied() || headResult?.isError === true;
    },
    get hasMore() {
      return nextCursor !== undefined || olderReadError !== undefined;
    },
    get loadingMore() {
      return pendingPage !== undefined;
    },
    get loadMoreError() {
      return olderReadError !== undefined;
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
}
