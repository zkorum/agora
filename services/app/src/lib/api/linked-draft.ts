import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";
import {
  draftActivityKey,
  type LinkedCatalogSource,
  type LinkedContribution,
  type LinkedConversationSource,
  type LinkedConversationType,
  managementActivityKey,
} from "$logic/agora/linked-conversation.js";
import type {
  PolisOutcome,
  PolisOutcomeRanking,
} from "$logic/agora/polis-analysis.js";
import { encodePlainText } from "$logic/agora/prioritization-item.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { TURNSTILE_CHALLENGE_REQUIRED } from "../../../../shared/src/types/turnstile.js";
import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationDraftLinkedContributions,
  postApiV1ConversationDraftLinkedCreate,
  postApiV1ConversationDraftLinkedMappingCatalogue,
  postApiV1ConversationDraftLinkedRetryMappingGeneration,
  postApiV1ConversationDraftLinkedReview,
  postApiV1ConversationDraftLinkedSave,
  postApiV1ConversationDraftLinkedSources,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationDraftLinkedContributionsResponse,
  PostApiV1ConversationDraftLinkedCreateData,
  PostApiV1ConversationDraftLinkedMappingCatalogueResponse,
  PostApiV1ConversationDraftLinkedRetryMappingGenerationData,
  PostApiV1ConversationDraftLinkedReviewResponse,
  PostApiV1ConversationDraftLinkedSaveData,
} from "./generated/types.gen.js";
import { isTransientReadFailure, safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

interface Scope {
  client: Client | undefined;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
  locale: Locale;
}
type GatheringPage = Extract<
  PostApiV1ConversationDraftLinkedContributionsResponse,
  { sourceType: "gathering" }
>;
type Page =
  | GatheringPage
  | ({
      sourceType: "polis";
    } & PostApiV1ConversationDraftLinkedMappingCatalogueResponse);
export type LinkedDraftSource =
  PostApiV1ConversationDraftLinkedCreateData["body"]["source"];
export type PublishedSelection = Extract<
  LinkedDraftSource,
  { kind: "published" }
>["selection"];
export type LinkedDraftReview =
  PostApiV1ConversationDraftLinkedReviewResponse & {
    editorRevision?: number;
  };
export type LinkedDraftReviewChange =
  PostApiV1ConversationDraftLinkedSaveData["body"]["change"];

export const linkedSourceCatalogKey = "linked-source-catalog";
const linkedContributionsKey = "linked-contributions";
export const linkedDraftReviewKey = "linked-draft-review";

export function clearUnavailableLinkedProjects({
  cache,
  userId,
  unavailable,
  except,
}: {
  cache: QueryClient;
  userId: string;
  unavailable: (projectSlugId: string) => boolean;
  except?: readonly unknown[];
}) {
  const queries = cache.getQueryCache();
  const current = except && queries.find({ queryKey: except, exact: true });
  for (const query of queries.findAll({
    predicate: (query) => {
      const project = query.meta?.linkedProjectSlugId;
      return (
        query !== current &&
        query.queryKey[1] === userId &&
        typeof project === "string" &&
        unavailable(project)
      );
    },
  })) {
    // Cancel late replies and notify mounted observers without reissuing a denied read.
    query.reset();
  }
}

interface SaveScope {
  client: Client;
  challenge: () => Promise<string | undefined> | undefined;
}

// Only a 428 starts a challenge. Cancelling leaves the editor open. A lost
// reply, including on the verified submission, goes to the caller's read-back.
async function submitLinkedChange<T>({
  challenge,
  send,
}: Pick<SaveScope, "challenge"> & {
  send: (headers?: { "x-turnstile-token": string }) => Promise<T>;
}) {
  try {
    return await send();
  } catch (error) {
    if (!hasHttpStatus(error, TURNSTILE_CHALLENGE_REQUIRED)) throw error;
    const verification = challenge();
    if (!verification) throw error;
    const token = await verification;
    if (!token) return;
    return await send({ "x-turnstile-token": token });
  }
}

export async function createLinkedDraft({
  client,
  body,
  challenge,
}: SaveScope & {
  body: PostApiV1ConversationDraftLinkedCreateData["body"];
}) {
  const result = await submitLinkedChange({
    challenge,
    send: (headers) =>
      postApiV1ConversationDraftLinkedCreate({
        client,
        body,
        headers,
        throwOnError: true,
      }),
  });
  if (!result) return "cancelled";
  if (result.data.draftSlugId !== body.draftSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
  return "saved";
}

export async function saveLinkedDraftReview({
  client,
  body,
  challenge,
}: SaveScope & {
  body: PostApiV1ConversationDraftLinkedSaveData["body"];
}) {
  const result = await submitLinkedChange({
    challenge,
    send: (headers) =>
      postApiV1ConversationDraftLinkedSave({
        client,
        body,
        headers,
        throwOnError: true,
      }),
  });
  if (!result) return "cancelled";
  if (
    result.data.draftSlugId !== body.draftSlugId ||
    result.data.revision <= body.expectedRevision
  )
    throw new ApiRequestError({ kind: "invalid-response" });
  return "saved";
}

export async function retryLinkedDraftGeneration({
  client,
  body,
  challenge,
}: SaveScope & {
  body: PostApiV1ConversationDraftLinkedRetryMappingGenerationData["body"];
}) {
  const result = await submitLinkedChange({
    challenge,
    send: (headers) =>
      postApiV1ConversationDraftLinkedRetryMappingGeneration({
        client,
        body,
        headers,
        throwOnError: true,
      }),
  });
  if (!result) return "cancelled";
  if (result.data.id !== body.generationId)
    throw new ApiRequestError({ kind: "invalid-response" });
  return "saved";
}

function firstCursor(): GatheringPage["nextCursor"] {
  return undefined;
}

async function readLinkedResource<T>({
  read,
  getUserId,
  userId,
  onSessionError,
  cache,
  signal,
  queryKey,
  resourceKey,
}: Pick<Scope, "getUserId" | "onSessionError"> & {
  read: () => Promise<T>;
  userId: string;
  cache: QueryClient;
  signal: AbortSignal;
  queryKey: readonly unknown[];
  resourceKey: readonly unknown[];
}) {
  try {
    const data = await read();
    throwIfAborted(signal);
    if (getUserId() !== userId) throw new SessionChangedError();
    return data;
  } catch (error) {
    if (signal.aborted || getUserId() !== userId) throw error;
    onSessionError(error);
    if (hasHttpStatus(error, [401, 403, 404])) {
      const queries = cache.getQueryCache();
      const current = queries.find({ queryKey, exact: true });
      // Let this read settle as denied so its mounted observer can offer Retry.
      current?.setState({ data: undefined });
      if (resourceKey[0] === linkedSourceCatalogKey) {
        // A catalog denial applies to every linked resource in this project.
        clearUnavailableLinkedProjects({
          cache,
          userId,
          except: queryKey,
          unavailable: (id) => id === resourceKey[2],
        });
      } else {
        for (const query of queries.findAll({ queryKey: resourceKey })) {
          if (query !== current) query.reset();
        }
        if (resourceKey[0] === linkedContributionsKey) {
          // A missing source and lost project access both return 404. Recheck
          // the parent screen before continuing to show its cached source.
          void cache.invalidateQueries({
            predicate: ({ queryKey: key, meta }) =>
              key[1] === userId &&
              meta?.linkedProjectSlugId === resourceKey[2] &&
              (key[0] === linkedSourceCatalogKey ||
                key[0] === linkedDraftReviewKey),
          });
        }
      }
    }
    throw error;
  }
}

export function linkedSourceCatalogOptions({
  client,
  getUserId,
  onSessionError,
  locale,
  projectSlugId,
}: Scope & { projectSlugId: string }) {
  const userId = getUserId();
  const resourceKey = [linkedSourceCatalogKey, userId, projectSlugId];
  return queryOptions({
    meta: {
      privateResultsUserId: userId,
      linkedProjectSlugId: projectSlugId,
    },
    queryKey: [...resourceKey, locale],
    ...safeReadRetry,
    staleTime: 0,
    refetchOnReconnect: true,
    queryFn:
      client && userId
        ? async ({ signal, client: cache, queryKey }) => {
            const { data } = await readLinkedResource({
              resourceKey,
              queryKey,
              cache,
              getUserId,
              userId,
              signal,
              onSessionError,
              read: () =>
                postApiV1ConversationDraftLinkedSources({
                  client,
                  signal,
                  headers: apiLanguageHeaders(locale),
                  body: { projectSlugId },
                  throwOnError: true,
                }),
            });
            return data.sources.map((row): LinkedCatalogSource => ({
              id:
                row.status === "draft"
                  ? draftActivityKey(row.slugId)
                  : row.slugId,
              slugId: row.slugId,
              title: row.title,
              status: row.status,
              conversationType: row.conversationType,
              contributions: [],
              linkedConversation: row.source
                ? {
                    sourceId: managementActivityKey(row.source),
                    selection: "specific",
                    selectedIds: [],
                    reviews: [],
                    closeSourceOnPublish: false,
                  }
                : undefined,
            }));
          }
        : skipToken,
  });
}

export function linkedContributionOptions({
  client,
  getUserId,
  onSessionError,
  locale,
  projectSlugId,
  sourceConversationSlugId,
  sourceType,
}: Scope & {
  projectSlugId: string;
  sourceConversationSlugId: string;
  sourceType: LinkedConversationType;
}) {
  const userId = getUserId();
  const resourceKey = [
    linkedContributionsKey,
    userId,
    projectSlugId,
    sourceConversationSlugId,
  ];
  return infiniteQueryOptions({
    meta: {
      privateResultsUserId: userId,
      linkedProjectSlugId: projectSlugId,
    },
    queryKey: [...resourceKey, locale, sourceType],
    ...(sourceType === "polis" && { gcTime: 0 }),
    initialPageParam: firstCursor(),
    getNextPageParam: (last: Page) =>
      last.sourceType === "gathering" ? last.nextCursor : undefined,
    ...safeReadRetry,
    // Keep the versions the facilitator sees stable while they are checking rows.
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: (query) => query.state.status === "error",
    queryFn:
      client && userId
        ? async ({
            signal,
            pageParam,
            client: cache,
            queryKey,
          }): Promise<Page> => {
            const options = {
              client,
              signal,
              headers: apiLanguageHeaders(locale),
              throwOnError: true,
            } as const;
            const body = { projectSlugId, sourceConversationSlugId };
            return await readLinkedResource({
              resourceKey,
              queryKey,
              cache,
              getUserId,
              userId,
              signal,
              onSessionError,
              read: async (): Promise<Page> => {
                if (sourceType === "polis") {
                  const { data } =
                    await postApiV1ConversationDraftLinkedMappingCatalogue({
                      ...options,
                      body,
                    });
                  return { sourceType, ...data };
                }
                const { data } =
                  await postApiV1ConversationDraftLinkedContributions({
                    ...options,
                    body: { ...body, cursor: pageParam },
                  });
                if (data.sourceType !== "gathering")
                  throw new ApiRequestError({ kind: "invalid-response" });
                return data;
              },
            });
          }
        : skipToken,
  });
}

export function linkedReviewOptions({
  client,
  getUserId,
  onSessionError,
  locale,
  draftSlugId,
  editorRevision,
  projectSlugId,
}: Scope & {
  draftSlugId: string;
  editorRevision?: number;
  projectSlugId: string | undefined;
}) {
  const userId = getUserId();
  const resourceKey = [linkedDraftReviewKey, userId, draftSlugId];
  return queryOptions({
    meta: {
      privateResultsUserId: userId,
      linkedProjectSlugId: projectSlugId,
    },
    queryKey: [...resourceKey, locale, editorRevision],
    ...safeReadRetry,
    staleTime: 0,
    refetchOnReconnect: true,
    queryFn:
      client && userId
        ? async ({
            signal,
            client: cache,
            queryKey,
          }): Promise<LinkedDraftReview> => {
            const { data } = await readLinkedResource({
              resourceKey,
              queryKey,
              cache,
              getUserId,
              userId,
              signal,
              onSessionError,
              read: () =>
                postApiV1ConversationDraftLinkedReview({
                  client,
                  signal,
                  headers: apiLanguageHeaders(locale),
                  body: { draftSlugId },
                  throwOnError: true,
                }),
            });
            if (data.draftSlugId !== draftSlugId)
              throw new ApiRequestError({ kind: "invalid-response" });
            return { ...data, editorRevision };
          }
        : skipToken,
    refetchInterval: ({ state }) => {
      if (state.status === "error") return false;
      const review = state.data?.review;
      if (review?.kind !== "selected") return false;
      const stateName = review.mappingGeneration?.status;
      return stateName === "queued" || stateName === "running" ? 3000 : false;
    },
  });
}

export function linkedDraftCanPublish(
  review: LinkedDraftReview["review"] | undefined,
) {
  return (
    review?.kind === "none" ||
    (review?.kind === "selected" &&
      !review.needsRefresh &&
      (!review.mappingGeneration ||
        review.mappingGeneration.status === "ready"))
  );
}

export function linkedReviewIsStale(data: LinkedDraftReview | undefined) {
  return (
    data?.editorRevision !== undefined && data.revision !== data.editorRevision
  );
}

/** A missing or restricted source read is not an unlinked activity. */
export function linkedReviewForPreview({
  data,
  error,
}: {
  data: LinkedDraftReview | undefined;
  error: Error | null;
}) {
  if (linkedReviewIsStale(data) || (error && !isTransientReadFailure(error)))
    return undefined;
  const review = data?.review;
  if (
    review?.kind === "source_unavailable" ||
    (review?.kind === "planned" && review.unavailable) ||
    (review?.kind === "selected" && review.needsRefresh)
  )
    return undefined;
  return review;
}

export function linkedPrioritizingStatements(
  review: LinkedDraftReview["review"] | undefined,
) {
  return review?.kind === "selected"
    ? (review.linkedItems?.map(({ sourceVersion, content }) => ({
        id: sourceVersion,
        content,
      })) ?? [])
    : [];
}

export interface LinkedMappingAnalysis {
  readonly outcomes: Readonly<
    Record<
      PolisOutcome,
      {
        qualified: readonly LinkedContribution[];
        lowerRanked: readonly LinkedContribution[];
      }
    >
  >;
  readonly voteCounts: ReadonlyMap<string, number>;
}

export function withLinkedContributions({
  source,
  pages,
}: {
  source: LinkedConversationSource;
  pages: readonly Page[];
}): {
  source: LinkedConversationSource;
  analysis: LinkedMappingAnalysis | undefined;
} {
  const first = pages.at(0);
  const contributions = new Map<string, LinkedContribution>();
  for (const page of pages) {
    if (page.sourceType === "gathering") {
      for (const row of page.responses) {
        contributions.set(row.responseSlugId, {
          id: row.sourceVersion,
          content: encodePlainText(
            row.answers.map(({ value }) => value).join("\n"),
          ),
          answers: row.answers,
        });
      }
    } else {
      for (const row of page.opinions)
        contributions.set(row.opinionSlugId, {
          id: row.sourceVersion,
          content: row.content,
        });
    }
  }
  const activity = {
    ...source,
    contributions: [...contributions.values()],
    responseFormat:
      first?.sourceType === "gathering" ? first.responseFormat : undefined,
  };
  if (first?.sourceType !== "polis" || first.kind === "unranked")
    return { source: activity, analysis: undefined };
  const voteCounts = new Map<string, number>();
  for (const { sourceVersion, voteCount } of first.opinions) {
    if (voteCount !== null) voteCounts.set(sourceVersion, voteCount);
  }
  function resolve(id: string) {
    return contributions.get(id) ?? [];
  }
  function ranking(outcome: PolisOutcomeRanking) {
    return {
      qualified: outcome.qualifiedOpinionIds.flatMap(resolve),
      lowerRanked: outcome.lowerRankedOpinionIds.flatMap(resolve),
    };
  }
  return {
    source: activity,
    analysis: {
      voteCounts,
      outcomes: {
        approved: ranking(first.outcomes.approved),
        rejected: ranking(first.outcomes.rejected),
        divisive: ranking(first.outcomes.divisive),
      },
    },
  };
}

// A response already shown with a newer version is not an unseen pin.
// The picker count and the submitted selection must agree on this.
export function unloadedResponsePins({
  pages,
  previous,
  hasMore,
}: {
  pages: readonly Page[];
  previous?: PublishedSelection;
  hasMore: boolean;
}) {
  if (!hasMore || previous?.sourceType !== "gathering") return [];
  const seen = new Set(
    pages.flatMap((page) =>
      page.sourceType === "gathering"
        ? page.responses.map((row) => row.responseSlugId)
        : [],
    ),
  );
  return (previous.selectedResponses ?? []).filter(
    (pin) => !seen.has(pin.responseSlugId),
  );
}

export function pinLinkedSelection({
  source,
  targetType,
  pages,
  selectedIds,
  closeSourceOnPublish,
  previous,
  hasMore,
}: {
  source: LinkedConversationSource;
  targetType: "polis" | "prioritizing";
  pages: readonly Page[];
  selectedIds: readonly string[];
  closeSourceOnPublish: boolean;
  previous?: PublishedSelection;
  hasMore: boolean;
}): PublishedSelection {
  const ids = new Set(selectedIds);
  const link = { sourceConversationSlugId: source.id, closeSourceOnPublish };
  if (source.conversationType === "polis") {
    const pins = new Map(
      pages.flatMap((page) =>
        page.sourceType === "polis"
          ? page.opinions.map(
              ({ opinionSlugId, sourceVersion }) =>
                [sourceVersion, { opinionSlugId, sourceVersion }] as const,
            )
          : [],
      ),
    );
    return {
      ...link,
      sourceType: "polis",
      selectedOpinions: [...ids].flatMap((id) => pins.get(id) ?? []),
    };
  }
  const pins = new Map(
    pages.flatMap((page) =>
      page.sourceType === "gathering"
        ? page.responses.map(
            ({ responseSlugId, sourceVersion }) =>
              [sourceVersion, { responseSlugId, sourceVersion }] as const,
          )
        : [],
    ),
  );
  const remaining = unloadedResponsePins({ pages, previous, hasMore }).filter(
    ({ sourceVersion }) => targetType !== "polis" || ids.has(sourceVersion),
  );
  return {
    ...link,
    sourceType: "gathering",
    selectedResponses: [
      ...remaining,
      ...[...ids].flatMap((id) => {
        const pin = pins.get(id);
        return pin ? [pin] : [];
      }),
    ],
  };
}
