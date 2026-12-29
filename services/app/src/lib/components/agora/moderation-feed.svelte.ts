import {
  createInfiniteQuery,
  createQuery,
  infiniteQueryOptions,
  skipToken,
  useQueryClient,
} from "@tanstack/svelte-query";
import { SvelteMap, SvelteURL } from "svelte/reactivity";

import { hasHttpStatus } from "#lib/api/api-request-error.js";
import { apiLanguageHeaders } from "#lib/api/create-api-client.js";
import {
  postApiV1ConversationManagementModerationChanges,
  postApiV1ConversationManagementModerationFeed,
} from "#lib/api/generated/sdk.gen.js";
import type {
  PostApiV1ConversationManagementModerationChangesResponse,
  PostApiV1ConversationManagementModerationFeedData,
  PostApiV1ConversationManagementModerationFeedResponse,
} from "#lib/api/generated/types.gen.js";
import { retireActivityRead } from "#lib/api/management-activity-cache.js";
import { participantRestrictionsKey } from "#lib/api/participant-moderation.js";
import { projectManagementOverviewKey } from "#lib/api/project-management-overview.js";
import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
import { SessionChangedError } from "#lib/api/session-changed-error.js";
import { page } from "$app/state";
import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
import {
  participantConversationHref,
  participantOpinionHref,
} from "$logic/agora/participant-paths.js";

import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
import { moderationContributionHash } from "./management-navigation.js";
import { getProjectManagementSession } from "./project-management-session.js";

type Request = PostApiV1ConversationManagementModerationFeedData["body"];
interface Selection {
  filter: Request["filter"];
  search: string;
}
type Page = PostApiV1ConversationManagementModerationFeedResponse;
const firstCursor = (): Request["cursor"] => undefined;

function combine(pages: Page[]) {
  const first = pages.at(0)?.published;
  if (!first) return;
  switch (first.kind) {
    case "mapping":
      return {
        ...first,
        items: pages.flatMap(({ published }) =>
          published.kind === "mapping" ? published.items : [],
        ),
      };
    case "comparisons":
      return {
        ...first,
        items: pages.flatMap(({ published }) =>
          published.kind === "comparisons" ? published.items : [],
        ),
      };
    case "gathering":
      return {
        ...first,
        responses: pages.flatMap(({ published }) =>
          published.kind === "gathering" ? published.responses : [],
        ),
      };
  }
}

export function createModerationFeed(getSlug: () => string | undefined) {
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const slug = $derived(getSlug());
  const owner = $derived(session.userId);
  const resource = $derived(["moderation-feed", owner, slug]);
  const meta = $derived({
    privateResultsUserId: owner,
    moderatedConversationSlugId: slug,
  });
  let deniedResource = $state.raw<typeof resource>();
  const revoked = $derived(deniedResource === resource);
  const selectionKey = $derived([...resource, "selection"]);
  const savedSelection = createQuery<Selection>(() => ({
    queryKey: selectionKey,
    queryFn: skipToken,
    meta,
  }));
  const location = $derived(page.shallow?.url ?? page.url);
  const linkedFilter = $derived.by(() => {
    if (!slug) return;
    const filter = location.searchParams.get("filter");
    return filter === "visible" || filter === "pending" ? filter : undefined;
  });
  let selection = $derived<Selection>(
    linkedFilter
      ? { filter: linkedFilter, search: "" }
      : (savedSelection.data ?? { filter: "all", search: "" }),
  );
  function apply(next: Selection) {
    selection = next;
    cache.setQueryData(selectionKey, next);
  }

  function revealContribution(node: HTMLElement) {
    const frame = requestAnimationFrame(() => {
      if (!node.isConnected || document.activeElement !== document.body) return;
      node.tabIndex = -1;
      node.focus({ preventScroll: true });
      node.scrollIntoView({ block: "center" });
    });
    return () => {
      cancelAnimationFrame(frame);
      node.removeAttribute("tabindex");
    };
  }
  const headers = $derived(apiLanguageHeaders(getDisplayLocale()));
  const queryKey = $derived([
    ...resource,
    "pages",
    headers["Accept-Language"],
    selection,
  ]);
  function accessDenied(error: unknown) {
    return hasHttpStatus(error, [401, 403, 404]);
  }
  function report(error: unknown) {
    session.reportSessionError(error);
    if (!owner || !slug || !accessDenied(error)) return;
    deniedResource = resource;
    participant = undefined;
    for (const query of cache.getQueryCache().findAll({
      predicate: ({ meta }) =>
        meta?.privateResultsUserId === owner &&
        meta.moderatedConversationSlugId === slug,
    })) {
      retireActivityRead({ cache, query });
    }
    cache.removeQueries({
      queryKey: [projectManagementOverviewKey, owner],
      type: "inactive",
    });
  }
  const options = $derived.by(() => {
    const client = session.client;
    const userId = owner;
    const conversationSlugId = slug;
    const applied = selection;
    const language = headers;
    return infiniteQueryOptions({
      queryKey,
      meta,
      enabled: !!client && !!userId && !!conversationSlugId && !revoked,
      ...safeReadRetry,
      initialPageParam: firstCursor(),
      getNextPageParam: (page: Page) => page.nextCursor,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      queryFn: async ({ pageParam, signal }) => {
        if (
          !client ||
          !userId ||
          !conversationSlugId ||
          userId !== session.userId
        )
          throw new SessionChangedError();
        try {
          const { data } = await postApiV1ConversationManagementModerationFeed({
            client,
            signal,
            headers: language,
            throwOnError: true,
            body: { conversationSlugId, ...applied, cursor: pageParam },
          });
          throwIfAborted(signal);
          if (userId !== session.userId) throw new SessionChangedError();
          return data;
        } catch (error) {
          if (
            !signal.aborted &&
            userId === session.userId &&
            conversationSlugId === slug
          )
            report(error);
          throw error;
        }
      },
    });
  });
  const query = createInfiniteQuery(() => options);
  const head = $derived(query.data?.pages[0]);
  const updates =
    createQuery<PostApiV1ConversationManagementModerationChangesResponse>(
      () => {
        const client = session.client;
        const userId = owner;
        const conversationSlugId = slug;
        const { search } = selection;
        const afterSubmissionSlugId = head?.changes?.latestPendingSlugId;
        const sinceRevision = head?.changes?.revision;
        return {
          queryKey: [
            ...resource,
            "updates",
            search,
            afterSubmissionSlugId,
            sinceRevision,
          ],
          meta,
          enabled:
            !!client &&
            !!userId &&
            !!conversationSlugId &&
            !!sinceRevision &&
            !revoked,
          refetchInterval: (entry) =>
            entry.state.status === "error" ? false : 15_000,
          ...safeReadRetry,
          queryFn: async ({ signal }) => {
            if (
              !client ||
              !userId ||
              !conversationSlugId ||
              userId !== session.userId
            )
              throw new SessionChangedError();
            try {
              const { data } =
                await postApiV1ConversationManagementModerationChanges({
                  client,
                  signal,
                  throwOnError: true,
                  body: {
                    conversationSlugId,
                    search,
                    afterSubmissionSlugId,
                    sinceRevision,
                  },
                });
              throwIfAborted(signal);
              if (userId !== session.userId) throw new SessionChangedError();
              if (data.changed || data.count > 0) {
                // Mark badges stale for Back without fetching project pages
                // while the facilitator is reading the queue.
                void cache.invalidateQueries({
                  queryKey: [projectManagementOverviewKey, userId],
                  refetchType: "none",
                });
              }
              return data;
            } catch (error) {
              if (
                !signal.aborted &&
                userId === session.userId &&
                conversationSlugId === slug
              )
                report(error);
              throw error;
            }
          },
        };
      },
    );
  const denied = $derived(
    revoked ||
      (query.isError && accessDenied(query.error)) ||
      (updates.isEnabled && updates.isError && accessDenied(updates.error)),
  );
  const pages = $derived(
    owner && !denied && query.data === cache.getQueryData(queryKey)
      ? (query.data?.pages ?? [])
      : [],
  );
  const result = $derived(combine(pages));
  const reviews = $derived(
    new SvelteMap(
      pages.flatMap((page) =>
        page.reviews.map((row) => [row.contributionSlugId, row] as const),
      ),
    ),
  );
  interface ParticipantTarget {
    contributionSlugId: string;
    opener: HTMLElement;
  }
  let participant = $state.raw<
    ParticipantTarget & { resource: typeof resource }
  >();
  let restrictionsToggle = $state.raw<HTMLButtonElement | null>(null);
  function contributionActions({
    contributionSlugId,
    publicSlug,
  }: {
    contributionSlugId: string;
    publicSlug?: string;
  }) {
    const review = reviews.get(contributionSlugId);
    if (!slug || !result || head?.isQv || !review || review.isSeed) return {};
    const source = resource;
    const href =
      result.kind === "mapping"
        ? participantOpinionHref({
            conversationSlugId: slug,
            opinionSlugId: contributionSlugId,
            publicSlug,
          })
        : participantConversationHref({ conversationSlugId: slug, publicSlug });
    return {
      link: new SvelteURL(href, page.url.origin).href,
      onModerateParticipant: review.canModerate
        ? (opener: HTMLElement) => {
            if (
              source !== resource ||
              denied ||
              !reviews.get(contributionSlugId)?.canModerate
            )
              return;
            participant = { contributionSlugId, opener, resource: source };
          }
        : undefined,
    };
  }
  // A concurrent rejection may move an already seen receipt to a later section.
  const receipts = $derived([
    ...new SvelteMap(
      pages
        .flatMap((page) => page.submissions)
        .map((row) => [row.submissionSlugId, row]),
    ).values(),
  ]);
  async function refresh() {
    // The setup badge shares the feed prefix; project cards are batched separately.
    if (owner)
      void cache.invalidateQueries({
        queryKey: [projectManagementOverviewKey, owner],
      });
    await cache.invalidateQueries({ queryKey: resource });
  }
  let refreshing = $state.raw<typeof options>();
  async function showNew() {
    if (denied || !owner || refreshing === options) return;
    const current = options;
    refreshing = current;
    try {
      await cache.cancelQueries({ queryKey: current.queryKey, exact: true });
      if (current !== options) return;
      void cache.invalidateQueries({
        queryKey: [projectManagementOverviewKey, owner],
      });
      void cache.invalidateQueries({
        queryKey: [...resource, "pages"],
        refetchType: "none",
      });
      void cache.invalidateQueries({
        queryKey: [...resource, "pending-count"],
      });
      void cache.invalidateQueries({
        queryKey: [...resource, participantRestrictionsKey],
      });
      const previous = head?.changes;
      // Replace the old collection only once the new first page succeeds.
      await cache.infiniteQuery({ ...current, pages: 1, staleTime: 0 });
      // A changed watermark starts its own check. An unchanged one needs to
      // resume polling if the previous check exhausted its retries.
      if (current === options && updates.isError && previous === head?.changes)
        await updates.refetch({ cancelRefetch: false });
    } catch {
      // The observed query retains the previous pages and exposes Retry.
    } finally {
      if (refreshing === current) refreshing = undefined;
    }
  }
  return {
    query,
    get linkedFilter() {
      return linkedFilter;
    },
    contributionTarget(contributionSlugId: string) {
      return linkedFilter === "visible" &&
        location.hash === moderationContributionHash(contributionSlugId)
        ? revealContribution
        : undefined;
    },
    contributionActions,
    get restrictionsToggle() {
      return restrictionsToggle;
    },
    set restrictionsToggle(button: HTMLButtonElement | null) {
      restrictionsToggle = button;
    },
    restoreFocus(opener: HTMLElement | undefined) {
      if (opener?.isConnected && !opener.matches(":disabled"))
        opener.focus({ preventScroll: true });
      if (document.activeElement !== opener) restrictionsToggle?.focus();
    },
    get participant() {
      return participant?.resource === resource && !denied
        ? participant
        : undefined;
    },
    closeParticipantModeration() {
      participant = undefined;
    },
    reportError: report,
    refresh,
    showNew,
    get refreshing() {
      return refreshing === options;
    },
    get queryKey() {
      return queryKey;
    },
    get result() {
      return result;
    },
    get isQv() {
      return pages.at(0)?.isQv ?? false;
    },
    review: (slug: string) => reviews.get(slug),
    get filter() {
      return selection.filter;
    },
    get counts() {
      return pages[0]?.counts;
    },
    get search() {
      return selection.search;
    },
    set search(search: string) {
      apply({ ...selection, search });
    },
    filterBy: (filter: Selection["filter"]) => {
      apply({ ...selection, filter });
    },
    get newCount() {
      return updates.isEnabled &&
        !updates.isError &&
        !denied &&
        (selection.filter === "pending" || selection.filter === "all")
        ? updates.data?.count
        : undefined;
    },
    get changed() {
      return (
        updates.isEnabled &&
        !updates.isError &&
        !denied &&
        updates.data?.changed
      );
    },
    get updatesRetry() {
      if (!updates.isEnabled || denied || !showReadRetry(updates)) return;
      return {
        loading: updates.isFetching,
        retry: () => void updates.refetch({ cancelRefetch: false }),
      };
    },
    get denied() {
      return denied;
    },
    get receipts() {
      return receipts;
    },
    get closed() {
      return head?.isClosed ?? false;
    },
    get pager() {
      return {
        more: query.hasNextPage,
        busy: query.isFetching,
        loadingMore: query.isFetchingNextPage,
        failed: query.isFetchNextPageError,
        loadMore: () => void query.fetchNextPage({ cancelRefetch: false }),
      };
    },
  };
}
export type ModerationFeed = ReturnType<typeof createModerationFeed>;
