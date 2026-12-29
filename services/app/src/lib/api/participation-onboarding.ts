import { type QueryClient, queryOptions } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { activeSessionOptions } from "./active-session.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationParticipantOnboardingStatus,
  postApiV1ConversationParticipantOnboardingSurveyRead,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1AuthSessionResponse,
  PostApiV1ConversationParticipantOnboardingStatusResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { boundedBallotRequest } from "./write-recovery.js";

export type ParticipationStatus =
  PostApiV1ConversationParticipantOnboardingStatusResponse;

export type ParticipationResult =
  // Only the caller still awaiting admission can send its original action.
  | { kind: "ready"; viewerId: string | undefined; onboarded: boolean }
  // Cancellation after a confirmed identity change can still return a draft owner.
  | { kind: "returned"; viewerId: string | undefined }
  | { kind: "interrupted" };

export interface ParticipationEntry {
  requestParticipation: (input: {
    action: "vote" | "contribute" | "survey";
    opener: HTMLElement;
    allowRecentStatus?: boolean;
    oncheckingchange?: (checking: boolean) => void;
    focusFallback?: () => HTMLElement | null;
    /** Suspend the caller before the first dialog, including a read error. */
    onpresent?: () => void;
  }) => Promise<ParticipationResult>;
  showParticipationRejection: (input: {
    status: Exclude<ParticipationStatus, { status: "ready" }>;
    opener: HTMLElement;
  }) => void;
}

interface ParticipationRead {
  client: Client;
  conversationSlugId: string;
  locale: Locale;
  viewerId: string | undefined;
}

export function forgetParticipationStatus({
  cache,
  conversationSlugId,
}: {
  cache: QueryClient;
  conversationSlugId: string;
}) {
  // A pending status read may also predate the settings change or rejection.
  cache.removeQueries({
    queryKey: ["participation-status", conversationSlugId],
  });
}

const readyStatusMs = 5 * 60_000;
const pendingStatusMs = 30_000;

export function hasRecentAdmission({
  cache,
  ...scope
}: ParticipationRead & { cache: QueryClient }) {
  const active = cache.getQueryData(activeSessionOptions(scope).queryKey);
  if (
    !active ||
    ("userId" in active ? active.userId : undefined) !== scope.viewerId
  )
    return false;
  const { queryKey } = participationStatusOptions({
    ...scope,
    sessionKind: active.kind,
    allowRecentStatus: true,
  });
  const state = cache.getQueryState(queryKey);
  return (
    state?.status === "success" &&
    state.fetchStatus === "idle" &&
    !state.isInvalidated &&
    state.data?.status === "ready" &&
    Date.now() - state.dataUpdatedAt < readyStatusMs
  );
}

export function participationStatusOptions({
  client,
  conversationSlugId,
  locale,
  viewerId,
  sessionKind,
  allowRecentStatus,
}: ParticipationRead & {
  sessionKind: PostApiV1AuthSessionResponse["kind"];
  allowRecentStatus: boolean;
}) {
  const headers = apiLanguageHeaders(locale);
  return queryOptions<ParticipationStatus>({
    queryKey: [
      "participation-status",
      conversationSlugId,
      viewerId,
      sessionKind,
      headers["Accept-Language"],
    ],
    gcTime: readyStatusMs,
    staleTime: ({ state }) => {
      if (
        !allowRecentStatus ||
        state.status !== "success" ||
        state.fetchStatus !== "idle"
      )
        return 0;
      return state.data?.status === "ready" ? readyStatusMs : pendingStatusMs;
    },
    queryFn: async ({ signal }) => {
      const { data } = await postApiV1ConversationParticipantOnboardingStatus({
        client,
        body: { conversationSlugId },
        headers,
        signal,
        throwOnError: true,
        cache: "no-store",
      });
      return data;
    },
    ...safeReadRetry,
  });
}

/** Shared by the cached form and the uncached check after a lost save reply. */
export async function readParticipationSurvey({
  client,
  conversationSlugId,
  locale,
  signal,
}: Omit<ParticipationRead, "viewerId"> & { signal: AbortSignal }) {
  const { data } = await boundedBallotRequest({
    signal,
    request: (signal) =>
      postApiV1ConversationParticipantOnboardingSurveyRead({
        client,
        body: { conversationSlugId, scopedRevision: true },
        headers: apiLanguageHeaders(locale),
        signal,
        throwOnError: true,
        cache: "no-store",
      }),
  });
  return data;
}

export function participationSurveyOptions({
  client,
  conversationSlugId,
  locale,
  viewerId,
}: ParticipationRead) {
  const headers = apiLanguageHeaders(locale);
  return queryOptions({
    queryKey: [
      "participation-survey",
      conversationSlugId,
      viewerId,
      headers["Accept-Language"],
    ],
    // Onboarding and My answers share this private snapshot. Release it only
    // once the last observer leaves, including when switching Analysis tabs.
    gcTime: 0,
    queryFn: ({ signal }) =>
      readParticipationSurvey({ client, conversationSlugId, locale, signal }),
    ...safeReadRetry,
    refetchOnReconnect: true,
  });
}
