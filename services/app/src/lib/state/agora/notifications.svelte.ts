import {
  hashKey,
  type QueryClient,
  type QueryFilters,
  QueryObserver,
  type QueryObserverResult,
  queryOptions,
} from "@tanstack/svelte-query";
import { createContext, untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { hasHttpStatus, isUncertainWrite } from "#lib/api/api-request-error.js";
import { boundedRead } from "#lib/api/create-api-client.js";
import type { Client } from "#lib/api/generated/client/index.js";
import {
  postApiV1NotificationInbox,
  postApiV1NotificationInboxMarkAllRead,
  postApiV1NotificationInboxMarkRead,
} from "#lib/api/generated/sdk.gen.js";
import type {
  PostApiV1NotificationInboxData,
  PostApiV1NotificationInboxResponse as NotificationPage,
} from "#lib/api/generated/types.gen.js";
import { watchNotificationStream } from "#lib/api/notification-stream.js";
import { projectManagementOverviewKey } from "#lib/api/project-management-overview.js";
import {
  isTransientReadFailure,
  readUncachedOutcome,
  retryAfterMs,
  safeReadRetry,
} from "#lib/api/safe-read-retry.js";

import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";

type InboxNotification = NotificationPage["notificationList"][number];
type ProjectPreview = NonNullable<NotificationPage["projectPreviews"]>[number];
type InboxBody = PostApiV1NotificationInboxData["body"];
export type NotificationCategory = NonNullable<InboxBody["category"]>;
type InboxFilters = Omit<InboxBody, "lastSlugId"> & {
  category: NotificationCategory;
};
export interface NotificationScope {
  projectSlugId: string;
  projectTitle: string;
  conversationSlugId?: string;
  conversationTitle?: string;
}
interface HistoryPage {
  cursor: string;
  nextCursor?: string;
  items: InboxNotification[];
  visit: number;
}
interface ProjectHistory {
  pages: readonly HistoryPage[];
  nextCursor?: string;
  loading: boolean;
  error: boolean;
}
interface SearchDraft {
  value: string;
  searchTypes: InboxFilters["searchTypes"];
}
export type NotificationSource = NonNullable<
  NotificationPage["sources"]
>[number];
interface MarkRow {
  slugId: string;
  version?: string;
}
type MarkTarget = MarkRow | "all";
type ExportItem = Extract<
  InboxNotification,
  { routeTarget: { type: "export" } }
>;

export function isExportNotification(
  item: InboxNotification,
): item is ExportItem {
  return "routeTarget" in item && item.routeTarget.type === "export";
}

function markTarget(row: InboxNotification): MarkRow | undefined {
  if (row.type === "activity_summary" && row.kind === "review") return;
  return row.type === "activity_summary"
    ? { slugId: row.slugId, version: row.version }
    : { slugId: row.slugId };
}

function rowKey(row: InboxNotification) {
  if (row.type === "opinion_vote")
    return `vote:${row.routeTarget.conversationSlugId}:${row.routeTarget.opinionSlugId}`;
  if ("routeTarget" in row) {
    if (row.routeTarget.type === "export")
      return `export:${row.routeTarget.exportSlugId}`;
    if (row.routeTarget.type === "import")
      return `import:${row.routeTarget.importSlugId}`;
  }
  return `row:${row.slugId}`;
}

function uniqueRows({
  incoming,
  existing = [],
}: {
  incoming: readonly InboxNotification[];
  existing?: readonly InboxNotification[];
}) {
  const seen = new SvelteSet(existing.map(rowKey));
  const slugs = new SvelteSet(existing.map((row) => row.slugId));
  return incoming.filter((row) => {
    const key = rowKey(row);
    if (seen.has(key) || slugs.has(row.slugId)) return false;
    seen.add(key);
    slugs.add(row.slugId);
    return true;
  });
}

function matches({ row, target }: { row: InboxNotification; target: MarkRow }) {
  return (
    row.slugId === target.slugId &&
    (row.type !== "activity_summary" || row.version === target.version)
  );
}

function confirmsRead({
  page,
  target,
  category,
}: {
  page: NotificationPage;
  target: MarkTarget;
  category: NotificationCategory;
}) {
  if (page.unreadCount === 0) return true;
  if (target !== "all")
    return page.notificationList.some(
      (row) => row.isRead && matches({ row, target }),
    );
  if (category === "all")
    return page.counts?.personal === 0 && page.counts.projects === 0;
  if (page.counts) return page.counts[category] === 0;
  return (
    !page.nextCursor &&
    !page.projectPreviews?.some((preview) => preview.unreadCount > 0) &&
    page.notificationList.every((row) => row.isRead || !markTarget(row))
  );
}

export interface Notifications {
  readonly items: readonly InboxNotification[];
  readonly suggestions: Readonly<NonNullable<NotificationPage["suggestions"]>>;
  readonly projectPreviews: ReadonlyMap<string, ProjectPreview>;
  readonly projectHistory: ReadonlyMap<string, ProjectHistory>;
  loadProjectHistory(projectSlugId: string): Promise<void>;
  readonly sources: ReadonlyMap<string, NotificationSource>;
  readonly expanded: ReadonlySet<string>;
  toggleGroup(id: string): void;
  readonly category: NotificationCategory;
  setCategory(category: NotificationCategory): void;
  readonly scope: NotificationScope | undefined;
  setScope(scope: NotificationScope | undefined): void;
  readonly counts: NotificationPage["counts"];
  readonly moreCategories: readonly string[];
  readonly invitations: Readonly<NonNullable<NotificationPage["invitations"]>>;
  readonly search: string;
  setSearch(input: SearchDraft): void;
  readonly filtered: boolean;
  clearFilters(): void;
  readonly unreadCount: number;
  readonly markingAll: boolean;
  markingRow(slugId: string): boolean;
  markRead(item: InboxNotification): Promise<void>;
  markAllRead(): Promise<void>;
  resolveExport(token: string): ExportItem | undefined;
  readonly hasEmailWarning: boolean;
  readonly badgeCount: number;
  readonly loading: boolean;
  readonly loadError: boolean;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly loadMoreError: boolean;
  readonly markReadError: boolean;
  readonly retrying: boolean;
  readonly retryingMarkRead: boolean;
  setRowVisible(input: { slugId: string; visible: boolean }): void;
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
  const badgeKey = [...key, "badge"];
  const badgeScope: InboxFilters = { category: "all", badgeOnly: true };
  const lifetime = new AbortController();
  const retired = () => lifetime.signal.aborted;
  const openers = new SvelteMap<
    string,
    { slugId: string; receipt?: ExportItem }
  >();
  const expanded = new SvelteSet<string>();
  const sources = new SvelteMap<string, NotificationSource>();
  let filters = $state.raw<InboxFilters>({ category: "all" });
  let selectedScope = $state.raw<NotificationScope>();
  let draft = $state.raw<SearchDraft>({ value: "", searchTypes: undefined });
  const term = $derived(draft.value.trim() || undefined);
  const filtered = $derived(!!term);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let unreadCount = $state(0);
  let rows = $state.raw<readonly InboxNotification[]>([]);
  const projectHistory = new SvelteMap<string, ProjectHistory>();
  const items = $derived([
    ...rows,
    ...Array.from(projectHistory.values()).flatMap((history) =>
      history.pages.flatMap((page) => page.items),
    ),
  ]);
  let headResult = $state.raw<QueryObserverResult<HeadPage>>();
  let hasEmailWarning = $state(false);
  const headDenied = () => headResult?.data?.denied === true;
  let nextCursor = $state<string>();
  const rowPages = new SvelteMap<
    string,
    {
      cursor: string;
      nextCursor?: string;
      visit: number;
      projectPreviews: NotificationPage["projectPreviews"];
    }
  >();
  const projectPreviews = $derived.by(() => {
    const previews = new SvelteMap<string, ProjectPreview>();
    for (const page of new Set(rowPages.values())) {
      for (const preview of page.projectPreviews ?? [])
        previews.set(preview.projectSlugId, preview);
    }
    for (const preview of headResult?.data?.projectPreviews ?? [])
      previews.set(preview.projectSlugId, preview);
    return previews;
  });
  const visibleRows = new SvelteSet<string>();
  let headCursor: string | undefined;
  const failedRefreshes = new SvelteSet<string>();
  let pendingPage = $state<symbol>();
  let olderReadError = $state(false);
  let fetchingHead = $state(false);
  const failedMarks = new SvelteMap<string, MarkTarget>();
  const confirmed = new SvelteMap<string, MarkRow>();
  const marking = new SvelteSet<string>();
  let markingAll = $state(false);
  let retryingMarkRead = $state(false);
  let open = false;
  let revalidateAccess = false;
  let visit = 0;
  let authorization = 0;
  function fetchPage({
    lastSlugId,
    signal,
    scope,
  }: {
    lastSlugId?: string;
    signal: AbortSignal;
    scope: InboxFilters;
  }) {
    return boundedRead({
      client: owner.client,
      signal,
      read: async (options) => {
        try {
          const { data } = await postApiV1NotificationInbox({
            ...options,
            body: { lastSlugId, ...scope },
          });
          return data;
        } catch (error) {
          if (!retired() && !signal.aborted) reportSessionError(error);
          throw error;
        }
      },
    });
  }
  let streamReady: Promise<void>;
  let streamConnected = false;
  let retryAt = 0;
  let refreshAfterMark = false;
  let confirmationTimer: ReturnType<typeof setTimeout> | undefined;
  let resumeTimer: ReturnType<typeof setTimeout> | undefined;
  function headOptions() {
    const scope = open ? filters : badgeScope;
    return queryOptions({
      queryKey: open ? [...key, "head", scope] : badgeKey,
      async queryFn({ signal }): Promise<HeadPage> {
        try {
          await streamReady;
          throwIfAborted(signal);
          clearTimeout(resumeTimer);
          resumeTimer = undefined;
          retryAt = 0;
          return await fetchPage({ signal, scope });
        } catch (error) {
          if (isInboxDenied(error)) return deniedPage;
          if (!signal.aborted)
            retryAt = Date.now() + (retryAfterMs(error) ?? 0);
          throw error;
        }
      },
      ...safeReadRetry,
      gcTime: scope.search ? 0 : 60_000,
      staleTime: open ? 0 : Infinity,
      refetchInterval(query) {
        const { data, dataUpdatedAt, error, fetchStatus } = query.state;
        if (
          data?.denied ||
          fetchStatus !== "idle" ||
          resumeTimer !== undefined ||
          typeof document === "undefined" ||
          document.hidden ||
          !navigator.onLine
        )
          return false;
        if (error) {
          if (!isTransientReadFailure(error) || (streamConnected && open))
            return false;
          const recovery = Math.max(
            query.state.errorUpdatedAt + 60_000,
            retryAt,
          );
          return Math.max(1, recovery - Date.now());
        }
        const fallback = streamConnected ? Infinity : 60_000;
        const delay = data?.refreshAfterMs;
        if (delay === undefined) return streamConnected ? false : fallback;
        return Math.min(
          fallback,
          Math.max(1, dataUpdatedAt + delay - Date.now()),
        );
      },
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    });
  }
  const head = new QueryObserver(queryClient, untrack(headOptions));

  function forgetInactiveHeads() {
    queryClient.removeQueries({ queryKey: [...key, "head"], type: "inactive" });
  }

  function mergeSources({
    page,
    incoming = page.notificationList,
  }: {
    page: NotificationPage;
    incoming?: InboxNotification[];
  }) {
    const updated = new Set(incoming.map((row) => row.slugId));
    for (const slugId of updated) sources.delete(slugId);
    for (const source of page.sources ?? [])
      if (updated.has(source.slugId)) sources.set(source.slugId, source);
  }

  function reconcileRead(row: InboxNotification): InboxNotification {
    const target = confirmed.get(row.slugId);
    if (!target) return row;
    if (row.isRead || !matches({ row, target })) {
      confirmed.delete(row.slugId);
      return row;
    }
    return { ...row, isRead: true };
  }

  function replaceRows(incoming: readonly InboxNotification[]) {
    rows = uniqueRows({ incoming });
    const retained = new SvelteSet(rows.map((row) => row.slugId));
    for (const id of rowPages.keys())
      if (!retained.has(id)) rowPages.delete(id);
    for (const [id, history] of projectHistory) {
      const first = history.pages[0]?.cursor ?? history.nextCursor;
      if (first !== projectPreviews.get(id)?.nextCursor) {
        discardHistory(id);
        continue;
      }
      for (const page of history.pages)
        for (const row of page.items) retained.add(row.slugId);
    }
    for (const id of sources.keys()) if (!retained.has(id)) sources.delete(id);
    for (const cursor of failedRefreshes)
      if (!rows.some((row) => rowPages.get(row.slugId)?.cursor === cursor))
        failedRefreshes.delete(cursor);
  }

  function lostProjectAccess(page: NotificationPage) {
    const current = new Set(page.sources?.map((source) => source.slugId));
    const participantProjects = new Set(
      page.sources
        ?.filter((source) => !source.canManage)
        .map((source) => source.projectSlugId),
    );
    const lost =
      page.notificationList.some(
        (row) => sources.has(row.slugId) && !current.has(row.slugId),
      ) ||
      Array.from(sources.values()).some(
        (source) =>
          source.canManage && participantProjects.has(source.projectSlugId),
      );
    if (lost) {
      forgetInactiveHeads();
      for (const id of projectHistory.keys()) discardHistory(id);
    }
    return lost;
  }

  function receive(page: NotificationPage) {
    const { notificationList, nextCursor: continuation } = page;
    const next = notificationList.map(reconcileRead);
    const restart = lostProjectAccess(page) || continuation !== headCursor;
    const reload = !!pendingPage || (restart && rowPages.size > 0);
    headCursor = continuation;
    cancelHistoryReads();
    visit++;
    pendingPage = undefined;
    queryClient.removeQueries({ queryKey: [...key, "older"] });
    if (restart) {
      nextCursor = continuation;
      olderReadError = false;
      rowPages.clear();
    }
    for (const row of next) rowPages.delete(row.slugId);
    const retained = rows.filter((row) => rowPages.has(row.slugId));
    replaceRows([...next, ...retained]);
    mergeSources({ page });
    if (reload && continuation) void loadMore();
    for (const slugId of visibleRows) refreshRow(slugId);
    if (revalidateAccess) {
      for (const row of retained)
        if (row.type === "activity_summary" || sources.has(row.slugId))
          refreshRow(row.slugId);
      revalidateAccess = false;
    }
  }

  function clearPages() {
    visit++;
    headCursor = undefined;
    rows = [];
    nextCursor = undefined;
    rowPages.clear();
    cancelHistoryReads();
    projectHistory.clear();
    expanded.clear();
    failedRefreshes.clear();
    sources.clear();
    pendingPage = undefined;
    olderReadError = false;
    queryClient.removeQueries({ queryKey: [...key, "older"] });
  }

  function recordInboxDenial() {
    void queryClient.cancelQueries({ queryKey: key }, { revert: false });
    queryClient.setQueryData(headOptions().queryKey, deniedPage);
  }

  function confirm(covered: ReadonlyMap<string, MarkRow>) {
    forgetInactiveHeads();
    const hadPendingPage = !!pendingPage;
    pendingPage = undefined;
    visit++;
    queryClient.removeQueries({ queryKey: [...key, "older"] });
    for (const [id, entry] of covered) {
      confirmed.set(id, entry);
      failedMarks.delete(id);
    }
    function markCovered(row: InboxNotification) {
      const entry = covered.get(row.slugId);
      return entry && !row.isRead && matches({ row, target: entry })
        ? { ...row, isRead: true }
        : row;
    }
    rows = rows.map(markCovered);
    cancelHistoryReads();
    for (const [id, history] of projectHistory)
      projectHistory.set(id, {
        ...history,
        pages: history.pages.map((page) => ({
          ...page,
          items: page.items.map(markCovered),
        })),
      });
    if (hadPendingPage) void loadMore();
  }

  async function acknowledge(target: MarkTarget) {
    if (!open || retired() || headDenied() || markingAll) return;
    const scope = filters;
    const { category, projectSlugId, conversationSlugId } = scope;
    if (target === "all" && (filtered || scope.search || category === "action"))
      return;
    const activeAuthorization = authorization;
    const stale = () =>
      retired() || activeAuthorization !== authorization || headDenied();
    const id = target === "all" ? hashKey([scope]) : target.slugId;
    if (marking.has(id)) return;
    if (target === "all") markingAll = true;
    else marking.add(id);
    const covered = new SvelteMap<string, MarkRow>();
    if (target === "all") {
      for (const row of items) {
        const entry = markTarget(row);
        if (!row.isRead && entry) covered.set(row.slugId, entry);
      }
    } else covered.set(id, target);
    const outcomePage =
      target === "all" ? undefined : findHistoryPage(target.slugId);
    const originalQuery = head.getCurrentQuery();
    let reconciled: NotificationPage | undefined;
    const options = {
      client: owner.client,
      signal: lifetime.signal,
      throwOnError: true,
    } as const;
    try {
      if (target === "all")
        await postApiV1NotificationInboxMarkAllRead({
          ...options,
          body: { category, projectSlugId, conversationSlugId },
        });
      else
        await postApiV1NotificationInboxMarkRead({ ...options, body: target });
    } catch (error) {
      if (stale()) return;
      reportSessionError(error);
      if (isInboxDenied(error)) {
        recordInboxDenial();
        return;
      }
      if (!isUncertainWrite(error)) {
        failedMarks.set(id, target);
        return;
      }
      try {
        const before = head.getCurrentResult();
        const page = await readUncachedOutcome({
          signal: lifetime.signal,
          read: () =>
            fetchPage({ signal: lifetime.signal, scope, ...outcomePage }),
        });
        if (stale()) return;
        if (
          !outcomePage &&
          originalQuery === head.getCurrentQuery() &&
          !before.isFetching &&
          before === head.getCurrentResult()
        )
          reconciled = page;
        if (!confirmsRead({ page, target, category })) {
          failedMarks.set(id, target);
          if (reconciled)
            queryClient.setQueryData(originalQuery.queryKey, page);
          else refreshAfterMark = true;
          return;
        }
      } catch (cause) {
        if (stale()) return;
        if (isInboxDenied(cause)) recordInboxDenial();
        else failedMarks.set(id, target);
        return;
      }
    } finally {
      if (target === "all") markingAll = false;
      else marking.delete(id);
      if (refreshAfterMark && !markingAll && !marking.size) {
        refreshAfterMark = false;
        confirmationTimer = setTimeout(() => void refresh(), 0);
      }
    }
    if (stale()) return;
    failedMarks.delete(id);
    confirm(covered);
    if (reconciled) {
      queryClient.setQueryData(originalQuery.queryKey, reconciled);
      return;
    }
    clearTimeout(confirmationTimer);
    if (streamConnected && !fetchingHead)
      confirmationTimer = setTimeout(() => void refresh(), 500);
    else void refresh();
  }

  async function refresh() {
    if (retired() || document.hidden || !navigator.onLine) return;
    clearTimeout(resumeTimer);
    resumeTimer = undefined;
    clearTimeout(confirmationTimer);
    if (Date.now() < retryAt) {
      head.setOptions(headOptions());
      return;
    }
    if (markingAll || marking.size) {
      refreshAfterMark = true;
      return;
    }
    const query = head.getCurrentQuery();
    const joinedInitialRead =
      query.state.fetchStatus === "fetching" && !query.state.data;
    await head.refetch();
    if (
      joinedInitialRead &&
      !retired() &&
      query === head.getCurrentQuery() &&
      !query.state.error &&
      !headDenied()
    )
      await head.refetch({ cancelRefetch: false });
  }

  async function refreshManagement() {
    const filters: QueryFilters = {
      predicate: ({ queryKey: [key, userId, , section] }) =>
        userId === owner.userId &&
        (key === projectManagementOverviewKey ||
          key === "gathering-review" ||
          (key === "contribution-submissions" && section === "counts") ||
          (key === "moderation-feed" &&
            (section === "pending-count" || section === "updates"))),
    };
    const cache = queryClient.getQueryCache();
    const pending = cache.findAll({ ...filters, fetchStatus: "fetching" });
    await Promise.all([
      queryClient.invalidateQueries(filters, { cancelRefetch: false }),
      ...pending.map(async (query) => {
        await Promise.allSettled([query.promise]);
        if (
          retired() ||
          query.state.isInvalidated ||
          cache.get(query.queryHash) !== query
        )
          return;
        await queryClient.invalidateQueries(
          { queryKey: query.queryKey, exact: true },
          { cancelRefetch: false },
        );
      }),
    ]);
  }

  function start() {
    function visibilityChanged() {
      clearTimeout(resumeTimer);
      resumeTimer = undefined;
      if (!document.hidden && navigator.onLine)
        resumeTimer = setTimeout(() => void refresh(), 1_000);
      head.setOptions(headOptions());
    }
    document.addEventListener("visibilitychange", visibilityChanged, lifetime);
    window.addEventListener("online", visibilityChanged, lifetime);
    window.addEventListener("offline", visibilityChanged, lifetime);
    streamReady = watchNotificationStream({
      client: owner.client,
      userId: owner.userId,
      signal: lifetime.signal,
      connectionChanged(connected) {
        if (retired() || streamConnected === connected) return;
        streamConnected = connected;
        head.setOptions(headOptions());
      },
      async refresh({ management }) {
        if (retired()) return;
        if (!management) return refresh();
        await Promise.all([refresh(), refreshManagement()]);
      },
    });
    const unsubscribe = head.subscribe((result) => {
      if (retired()) return;
      fetchingHead = result.isFetching;
      if (result.data?.denied) {
        refreshAfterMark = false;
        clearTimeout(confirmationTimer);
        authorization++;
        forgetInactiveHeads();
        headResult = result;
        clearPages();
        openers.clear();
        confirmed.clear();
        failedMarks.clear();
        unreadCount = 0;
        hasEmailWarning = false;
        return;
      }
      if (result.isFetching) {
        clearTimeout(confirmationTimer);
        if (open && !headResult && result.data) {
          headResult = result;
          receive(result.data);
        }
        return;
      }
      if (open) headResult = result;
      if (result.isSuccess) {
        hasEmailWarning = result.data.stickyNotificationList.length > 0;
        unreadCount = result.data.unreadCount ?? unreadCount;
        if (open) receive(result.data);
      }
    });
    return () => {
      clearTimeout(searchTimer);
      clearTimeout(confirmationTimer);
      clearTimeout(resumeTimer);
      lifetime.abort();
      unsubscribe();
      queryClient.removeQueries({ queryKey: key });
    };
  }

  function setOpen(next: boolean) {
    if (open === next) return;
    open = next;
    revalidateAccess = open;
    visit++;
    if (!open) {
      const result = head.getCurrentResult();
      if (result.isSuccess && !result.isFetching) {
        const { stickyNotificationList, unreadCount, refreshAfterMs, denied } =
          result.data;
        queryClient.setQueryData<HeadPage>(
          badgeKey,
          {
            notificationList: [],
            stickyNotificationList,
            unreadCount,
            refreshAfterMs,
            denied,
          },
          { updatedAt: result.dataUpdatedAt },
        );
      } else queryClient.removeQueries({ queryKey: badgeKey });
      cancelHistoryReads();
      queryClient.removeQueries({ queryKey: [...key, "older"] });
      pendingPage = undefined;
      failedRefreshes.clear();
      olderReadError = false;
    }
    head.setOptions(headOptions());
  }

  function readOlderPage({
    cursor,
    projectSlugId,
  }: {
    cursor: string;
    projectSlugId?: string;
  }) {
    const scope = projectSlugId ? historyScope(projectSlugId) : filters;
    return queryClient.query({
      ...safeReadRetry,
      queryKey: projectSlugId
        ? [...key, "project", projectSlugId, scope, cursor]
        : [...key, "older", scope, cursor],
      queryFn: ({ signal }) => fetchPage({ lastSlugId: cursor, signal, scope }),
      gcTime: 0,
    });
  }

  function historyScope(projectSlugId: string): InboxFilters {
    return { ...filters, category: "projects", projectSlugId };
  }

  function findHistoryPage(slugId: string) {
    for (const [id, history] of projectHistory) {
      const page = history.pages.find(({ items }) =>
        items.some((row) => row.slugId === slugId),
      );
      if (page) return { scope: historyScope(id), lastSlugId: page.cursor };
    }
    return undefined;
  }

  function discardHistory(id: string) {
    const history = projectHistory.get(id);
    if (!history) return;
    projectHistory.delete(id);
    queryClient.removeQueries({ queryKey: [...key, "project", id] });
    for (const page of history.pages)
      for (const row of page.items) sources.delete(row.slugId);
  }

  function cancelHistoryReads() {
    for (const [id, history] of projectHistory) {
      if (!history.loading) continue;
      projectHistory.set(id, { ...history, loading: false });
      queryClient.removeQueries({ queryKey: [...key, "project", id] });
    }
  }

  function refreshVisibleHistory(projectSlugId: string) {
    const history = projectHistory.get(projectSlugId);
    if (!history || history.loading || history.error) return;
    const stale = history.pages.find(
      (page) =>
        page.visit !== visit &&
        page.items.some((row) => visibleRows.has(row.slugId)),
    );
    if (stale)
      void readProjectHistory({ projectSlugId, refreshCursor: stale.cursor });
  }

  async function readProjectHistory({
    projectSlugId,
    refreshCursor,
  }: {
    projectSlugId: string;
    refreshCursor?: string;
  }) {
    const history = projectHistory.get(projectSlugId);
    const cursor =
      refreshCursor ??
      (history
        ? history.nextCursor
        : projectPreviews.get(projectSlugId)?.nextCursor);
    if (
      !cursor ||
      history?.loading ||
      !expanded.has(projectSlugId) ||
      !open ||
      retired() ||
      headDenied() ||
      term !== filters.search
    )
      return;
    const request = {
      pages: history?.pages ?? [],
      nextCursor: history ? history.nextCursor : cursor,
      loading: true,
      error: history?.error ?? false,
    };
    projectHistory.set(projectSlugId, request);
    const current = () =>
      !retired() && projectHistory.get(projectSlugId) === request;
    try {
      const page = await readOlderPage({ cursor, projectSlugId });
      if (!current()) return;
      if (lostProjectAccess(page)) {
        void head.refetch();
        return;
      }
      const index = request.pages.findIndex((entry) => entry.cursor === cursor);
      const before = index < 0 ? request.pages : request.pages.slice(0, index);
      const tail =
        index >= 0 && request.pages[index + 1]?.cursor === page.nextCursor
          ? request.pages.slice(index + 1)
          : [];
      const replaced = new Set(
        request.pages
          .slice(before.length, request.pages.length - tail.length)
          .flatMap((entry) => entry.items),
      );
      const older = uniqueRows({
        incoming: page.notificationList,
        existing: replaced.size
          ? items.filter((item) => !replaced.has(item))
          : items,
      });
      for (const row of replaced) sources.delete(row.slugId);
      mergeSources({ page, incoming: older });
      const updated = {
        cursor,
        nextCursor: page.nextCursor,
        items: older.map(reconcileRead),
        visit,
      };
      const pages = [...before, updated, ...tail];
      projectHistory.set(projectSlugId, {
        pages,
        nextCursor: pages.at(-1)?.nextCursor,
        loading: false,
        error: false,
      });
      refreshVisibleHistory(projectSlugId);
    } catch (error) {
      if (!current()) return;
      if (isInboxDenied(error)) recordInboxDenial();
      else
        projectHistory.set(projectSlugId, {
          ...request,
          nextCursor: cursor,
          loading: false,
          error: true,
        });
    }
  }

  async function refreshOlderRows(cursor: string) {
    const activeVisit = visit;
    try {
      const page = await readOlderPage({ cursor });
      if (visit !== activeVisit || retired()) return;
      const start = rows.findIndex(
        (row) => rowPages.get(row.slugId)?.cursor === cursor,
      );
      if (start < 0) return;
      const old = rows[start];
      const changed =
        lostProjectAccess(page) ||
        page.nextCursor !== rowPages.get(old.slugId)?.nextCursor;
      const tail = changed
        ? []
        : rows
            .slice(start)
            .filter((row) => rowPages.get(row.slugId)?.cursor !== cursor);
      if (changed) {
        nextCursor = page.nextCursor;
        olderReadError = false;
      }
      failedRefreshes.delete(cursor);
      appendPage({ page, cursor, before: rows.slice(0, start), tail });
    } catch (error) {
      if (visit !== activeVisit || retired()) return;
      if (isInboxDenied(error)) {
        recordInboxDenial();
        return;
      }
      failedRefreshes.add(cursor);
    }
  }

  function refreshRow(slugId: string) {
    if (!open || retired() || fetchingHead) return;
    const page = rowPages.get(slugId);
    if (!page) {
      const projectSlugId = sources.get(slugId)?.projectSlugId;
      if (projectSlugId) refreshVisibleHistory(projectSlugId);
      return;
    }
    if (page.visit === visit || failedRefreshes.has(page.cursor)) return;
    page.visit = visit;
    void refreshOlderRows(page.cursor);
  }

  function appendPage({
    page,
    cursor,
    before,
    tail = [],
  }: {
    page: NotificationPage;
    cursor: string;
    before: readonly InboxNotification[];
    tail?: readonly InboxNotification[];
  }) {
    const older = uniqueRows({
      incoming: page.notificationList,
      existing: before,
    });
    const source = {
      cursor,
      visit,
      nextCursor: page.nextCursor,
      projectPreviews: page.projectPreviews,
    };
    for (const row of older) rowPages.set(row.slugId, source);
    mergeSources({ page, incoming: older });
    replaceRows([...before, ...older.map(reconcileRead), ...tail]);
  }

  async function loadMore() {
    const cursor = nextCursor;
    if (!open || pendingPage || retired()) return;
    const failed = failedRefreshes.values().next().value;
    if (!cursor && !failed) return;
    const request = Symbol();
    pendingPage = request;
    try {
      if (failed) {
        await refreshOlderRows(failed);
        return;
      }
      if (!cursor) return;
      const page = await readOlderPage({ cursor });
      if (retired() || pendingPage !== request || nextCursor !== cursor) return;
      olderReadError = false;
      nextCursor = page.nextCursor;
      appendPage({ page, cursor, before: rows });
    } catch (error) {
      if (!retired() && pendingPage === request && nextCursor === cursor) {
        if (isInboxDenied(error)) recordInboxDenial();
        else olderReadError = true;
      }
    } finally {
      if (pendingPage === request) pendingPage = undefined;
    }
  }

  function applyFilters(category: NotificationCategory = filters.category) {
    clearTimeout(searchTimer);
    const next = {
      category,
      projectSlugId: selectedScope?.projectSlugId,
      conversationSlugId: selectedScope?.conversationSlugId,
      search: term,
      searchTypes: term ? draft.searchTypes : undefined,
    };
    if (retired() || hashKey([next]) === hashKey([filters])) return;
    const previous = [...key, "head", filters];
    const sensitive =
      headDenied() ||
      (headResult?.data?.invitations?.length ?? 0) > 0 ||
      headResult?.data?.sources?.some((source) => source.canManage);
    filters = next;
    clearPages();
    headResult = undefined;
    if (open) head.setOptions(headOptions());
    if (sensitive)
      queryClient.removeQueries({ queryKey: previous, exact: true });
  }

  function setScope(input: NotificationScope | undefined) {
    selectedScope = input;
    draft = { value: "", searchTypes: undefined };
    applyFilters();
  }

  function failedMark() {
    for (const [id, target] of failedMarks) {
      if (target === "all") {
        if (!filtered && id === hashKey([filters])) return target;
      } else if (items.some((row) => !row.isRead && matches({ row, target })))
        return target;
    }
    return undefined;
  }

  return {
    start,
    setOpen,
    setRowVisible({ slugId, visible }: { slugId: string; visible: boolean }) {
      if (!visible) {
        visibleRows.delete(slugId);
        return;
      }
      visibleRows.add(slugId);
      refreshRow(slugId);
    },
    sources,
    projectHistory,
    loadProjectHistory(projectSlugId: string) {
      return readProjectHistory({ projectSlugId });
    },
    expanded,
    toggleGroup(id: string) {
      if (expanded.delete(id)) discardHistory(id);
      else expanded.add(id);
    },
    get category() {
      return filters.category;
    },
    setCategory: applyFilters,
    get scope() {
      return headDenied() ? undefined : selectedScope;
    },
    setScope,
    get suggestions() {
      return headResult?.data?.suggestions ?? [];
    },
    get projectPreviews() {
      return projectPreviews;
    },
    get counts() {
      return headResult?.data?.counts;
    },
    get moreCategories() {
      return headResult?.data?.moreCategories ?? [];
    },
    get invitations() {
      return headResult?.data?.invitations ?? [];
    },
    get filtered() {
      return filtered;
    },
    clearFilters() {
      setScope(undefined);
    },
    get search() {
      return draft.value;
    },
    setSearch(input: SearchDraft) {
      if (retired()) return;
      draft = input;
      if (term !== filters.search) cancelHistoryReads();
      clearTimeout(searchTimer);
      if (!term) applyFilters();
      else searchTimer = setTimeout(applyFilters, 250);
    },
    get unreadCount() {
      return unreadCount;
    },
    get markingAll() {
      return markingAll;
    },
    markingRow(slugId: string) {
      return markingAll || marking.has(slugId);
    },
    async markRead(item: InboxNotification) {
      const target = markTarget(item);
      if (!item.isRead && target) await acknowledge(target);
    },
    async markAllRead() {
      await acknowledge("all");
    },
    captureOpener(row: string) {
      const token = crypto.randomUUID();
      const item = items.find((entry) => entry.slugId === row);
      const receipt = item && isExportNotification(item) ? item : undefined;
      openers.set(token, { slugId: row, receipt });
      return token;
    },
    resolveOpener(token: string) {
      return openers.get(token)?.slugId;
    },
    resolveExport(token: string) {
      return openers.get(token)?.receipt;
    },
    get items() {
      return items;
    },
    get badgeCount() {
      return unreadCount;
    },
    get hasEmailWarning() {
      return hasEmailWarning;
    },
    get loading() {
      return headResult === undefined || term !== filters.search;
    },
    get loadError() {
      return headDenied() || headResult?.isError === true;
    },
    get hasMore() {
      return (
        nextCursor !== undefined || failedRefreshes.size > 0 || !!pendingPage
      );
    },
    get loadingMore() {
      return pendingPage !== undefined;
    },
    get loadMoreError() {
      return olderReadError || failedRefreshes.size > 0;
    },
    get retrying() {
      return fetchingHead && (headDenied() || headResult?.isError === true);
    },
    get retryingMarkRead() {
      return retryingMarkRead;
    },
    get markReadError() {
      return failedMark() !== undefined;
    },
    loadMore,
    async retry() {
      applyFilters();
      await head.refetch({ cancelRefetch: false });
    },
    async retryMarkRead() {
      const target = failedMark();
      if (!target || retryingMarkRead) return;
      retryingMarkRead = true;
      try {
        await acknowledge(target);
      } finally {
        retryingMarkRead = false;
      }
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
  $effect(observeVisit);
  $effect(observeAccount);
  setNotifications(() => inbox);
}
