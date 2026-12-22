import {
  type InfiniteData,
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";
import { projectInvitationAddress } from "$logic/agora/project-publication.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import type { ConversationPageRead } from "./conversation-page-query.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import { refreshExploreProjects } from "./explore-projects.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementShareListing,
  postApiV1ProjectManagementShareRead,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ParticipantHistoryListResponse,
  PostApiV1ProjectManagementNavigationResponse,
  PostApiV1ProjectManagementOverviewResponse,
  PostApiV1ProjectManagementShareListingData,
  PostApiV1ProjectManagementShareReadResponse,
} from "./generated/types.gen.js";
import { refreshOrganizationProjectListings } from "./organization-pages.js";
import { refreshProjectInvitation } from "./participant-project-page.js";
import {
  type ProjectListRead,
  projectManagementListKey,
  projectManagementNavigationKey,
  projectManagementSettingsKey,
} from "./project-management-cache.js";
import { projectManagementOverviewKey } from "./project-management-overview.js";
import {
  clearUnavailableProjectSettings,
  isProjectSettingsUnavailable,
} from "./project-management-settings.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type ShareSettings = PostApiV1ProjectManagementShareReadResponse;
export type ListingChange =
  PostApiV1ProjectManagementShareListingData["body"]["change"];

type Project = Extract<ShareSettings, { shareable: true }>;

export function refreshProjectLinks({
  cache,
  userId,
  project,
  previousSlug,
}: {
  cache: QueryClient;
  userId: string;
  project: Project;
  previousSlug?: string;
}) {
  const { projectSlugId, directoryVisibility, publicSlug } = project;
  const permanent = projectInvitationAddress(projectSlugId);
  if (previousSlug !== publicSlug) {
    const history = { queryKey: ["participant-history", userId] };
    void cache.cancelQueries(history);
    cache.setQueriesData<InfiniteData<PostApiV1ParticipantHistoryListResponse>>(
      history,
      (entry) =>
        entry && {
          ...entry,
          pages: entry.pages.map((page) => ({
            ...page,
            visits: page.visits.map((visit) => {
              if (visit.projectSlugId === projectSlugId)
                return { ...visit, projectAddress: publicSlug ?? permanent };
              if (
                publicSlug &&
                visit.projectAddress === publicSlug &&
                visit.projectSlugId
              )
                return {
                  ...visit,
                  projectAddress: projectInvitationAddress(visit.projectSlugId),
                };
              return visit;
            }),
          })),
        },
    );
    void cache.invalidateQueries(history);
  }
  const discovery = {
    cache,
    unlistedPublicSlug:
      directoryVisibility === "unlisted" || previousSlug !== publicSlug
        ? (previousSlug ?? permanent)
        : undefined,
  };
  void refreshExploreProjects(discovery);
  void refreshOrganizationProjectListings(discovery);
  refreshProjectInvitation({
    cache,
    projectAddress: permanent,
    directoryVisibility,
    publicSlug,
  });
  if (publicSlug && publicSlug === previousSlug) {
    refreshProjectInvitation({
      cache,
      projectAddress: publicSlug,
      directoryVisibility,
      publicSlug,
    });
    const branded = { queryKey: ["branded-conversation-page", publicSlug] };
    void cache.cancelQueries(branded);
    void cache.invalidateQueries(branded);
  } else {
    for (const address of [previousSlug, publicSlug]) {
      if (!address) continue;
      const page = { queryKey: ["participant-project-page", address] };
      const branded = { queryKey: ["branded-conversation-page", address] };
      void cache.cancelQueries(page);
      void cache.cancelQueries(branded);
      cache.setQueriesData<InfiniteData<{ kind: "unavailable" }>>(page, {
        pages: [{ kind: "unavailable" }],
        pageParams: [undefined],
      });
      cache.setQueriesData<ConversationPageRead>(branded, {
        kind: "unavailable",
      });
      void cache.invalidateQueries(page);
      void cache.invalidateQueries(branded);
    }
  }
  const standalone = { queryKey: ["conversation-page"] };
  void cache.cancelQueries(standalone);
  cache.setQueriesData<ConversationPageRead>(standalone, (entry) => {
    if (entry?.kind !== "available") return entry;
    const { conversation } = entry;
    if (
      conversation.projectSlugId !== projectSlugId ||
      conversation.publicProjectSlug === publicSlug
    )
      return entry;
    return {
      ...entry,
      conversation: {
        ...conversation,
        publicProjectSlug: publicSlug,
        bannerImageUrl: undefined,
      },
    };
  });
  void cache.invalidateQueries(standalone);
  const overview = {
    queryKey: [projectManagementOverviewKey, userId, projectSlugId],
  };
  const navigation = {
    queryKey: [projectManagementNavigationKey, userId, projectSlugId],
  };
  const lists = { queryKey: [projectManagementListKey, userId] };
  void cache.cancelQueries(lists);
  void cache.cancelQueries(overview);
  void cache.cancelQueries(navigation);
  cache.setQueriesData<ProjectListRead>(lists, (entry) => {
    if (!entry || typeof entry === "string") return entry;
    return {
      ...entry,
      projects: entry.projects.map((item) =>
        item.projectSlugId === projectSlugId
          ? { ...item, directoryVisibility }
          : item,
      ),
    };
  });
  cache.setQueriesData<
    InfiniteData<PostApiV1ProjectManagementOverviewResponse>
  >(
    overview,
    (entry) =>
      entry && {
        ...entry,
        pages: entry.pages.map((page) => ({
          ...page,
          directoryVisibility,
          publicSlug,
        })),
      },
  );
  cache.setQueriesData<PostApiV1ProjectManagementNavigationResponse | null>(
    navigation,
    (entry) => entry && { ...entry, directoryVisibility, publicSlug },
  );
  void cache.invalidateQueries(overview);
  void cache.invalidateQueries(navigation);
  void cache.invalidateQueries(lists);
}

export function projectShareOptions({
  client,
  userId,
  projectSlugId,
  locale,
  current,
  onSessionError,
}: {
  client: Client | undefined;
  userId: string;
  projectSlugId: string;
  locale: Locale;
  current: () => boolean;
  onSessionError: (error: unknown) => void;
}) {
  const queryKey = [
    projectManagementSettingsKey,
    userId,
    projectSlugId,
    "share",
  ];
  return queryOptions({
    queryKey,
    meta: { privateResultsUserId: userId },
    ...safeReadRetry,
    queryFn: !client
      ? skipToken
      : async ({ signal, client: cache }): Promise<ShareSettings | null> => {
          try {
            const { data } = await postApiV1ProjectManagementShareRead({
              client,
              signal,
              headers: apiLanguageHeaders(locale),
              body: { projectSlugId },
              throwOnError: true,
            });
            throwIfAborted(signal);
            if (!current()) throw new SessionChangedError();
            if (data.shareable && data.projectSlugId === projectSlugId) {
              const previous = cache.getQueryData<ShareSettings | null>(
                queryKey,
              );
              const cached = previous?.shareable
                ? previous
                : cache.getQueryData<
                    InfiniteData<PostApiV1ProjectManagementOverviewResponse>
                  >([
                    projectManagementOverviewKey,
                    userId,
                    projectSlugId,
                    apiLanguageHeaders(locale)["Accept-Language"],
                  ])?.pages[0];
              if (
                cached &&
                (cached.publicSlug !== data.publicSlug ||
                  (cached.directoryVisibility !== undefined &&
                    cached.directoryVisibility !== data.directoryVisibility))
              ) {
                refreshProjectLinks({
                  cache,
                  userId,
                  project: data,
                  previousSlug: cached.publicSlug,
                });
              }
            }
            return data;
          } catch (error) {
            if (signal.aborted || !current()) throw error;
            onSessionError(error);
            if (!isProjectSettingsUnavailable(error)) throw error;
            clearUnavailableProjectSettings({
              cache,
              userId,
              projectSlugId,
              readingQueryKey: queryKey,
            });
            return null;
          }
        },
  });
}

export async function saveProjectListing({
  client,
  projectSlugId,
  change,
  locale,
}: {
  client: Client;
  projectSlugId: string;
  change: ListingChange;
  locale: Locale;
}) {
  const { data } = await postApiV1ProjectManagementShareListing({
    client,
    headers: apiLanguageHeaders(locale),
    body: { projectSlugId, change },
    throwOnError: true,
  });
  return data;
}
