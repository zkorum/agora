import { queryOptions } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationParticipantOnboardingStatus,
  postApiV1ConversationParticipantOnboardingSurveyRead,
} from "./generated/sdk.gen.js";
import type { PostApiV1ConversationParticipantOnboardingStatusResponse } from "./generated/types.gen.js";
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

export function participationStatusOptions({
  client,
  conversationSlugId,
  locale,
  viewerId,
}: ParticipationRead) {
  const headers = apiLanguageHeaders(locale);
  return queryOptions({
    queryKey: [
      "participation-status",
      conversationSlugId,
      viewerId,
      headers["Accept-Language"],
    ],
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
        body: { conversationSlugId },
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
