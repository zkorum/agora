import {
  type QueryClient,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";
import { displayLanguageCode } from "$logic/shared/display-language.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationEmailUpdateTestStatus,
  postApiV1ProjectManageEmailUpdateCancel,
  postApiV1ProjectManageEmailUpdateEstimate,
  postApiV1ProjectManageEmailUpdateHistoryDetail,
  postApiV1ProjectManageEmailUpdateHistoryList,
  postApiV1ProjectManageEmailUpdateHistoryPreview,
  postApiV1ProjectManageEmailUpdatePrepare,
  postApiV1ProjectManageEmailUpdateSend,
  postApiV1ProjectManageEmailUpdateTest,
  postApiV1ProjectManageEmailUpdateWorkspace,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ProjectManageEmailUpdateHistoryListResponse,
  PostApiV1ProjectManageEmailUpdatePrepareResponse,
  PostApiV1ProjectManageEmailUpdateWorkspaceResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export const projectEmailUpdateKey = "project-email-update";

export function clearUnavailableEmailUpdates({
  cache,
  userId,
  unavailable,
  recheckActive = true,
}: {
  cache: QueryClient;
  userId: string;
  unavailable: (
    project: string,
    conversation: unknown,
    operation: unknown,
  ) => boolean;
  recheckActive?: boolean;
}) {
  const filters = {
    queryKey: [projectEmailUpdateKey, userId],
    predicate: ({ queryKey: [, , project, conversation, , operation] }) =>
      typeof project === "string" &&
      unavailable(project, conversation, operation),
  } satisfies QueryFilters;
  // Removal cancels late reads; mounted observers also need to drop their data.
  cache.removeQueries({ ...filters, type: "inactive" });
  if (recheckActive) {
    void cache.resetQueries({ ...filters, type: "active" });
  } else {
    // A denied bookmark must clear private data without retrying the same read.
    for (const query of cache
      .getQueryCache()
      .findAll({ ...filters, type: "active" }))
      query.reset();
  }
}

export interface ProjectEmailUpdateScope {
  projectSlugId: string;
  conversationSlugId?: string;
}
export type ProjectEmailUpdateWorkspace = Extract<
  PostApiV1ProjectManageEmailUpdateWorkspaceResponse,
  { success: true }
>;
export type ProjectEmailUpdateReview = Extract<
  PostApiV1ProjectManageEmailUpdatePrepareResponse,
  { success: true }
>["review"];
type HistoryList = PostApiV1ProjectManageEmailUpdateHistoryListResponse;
type HistoryPage = Extract<HistoryList, { success: true }>;
type HistoryCursor = HistoryPage["nextCursor"];
export type ProjectEmailUpdateStatus = HistoryPage["items"][number]["status"];

interface ReadInput {
  client: Client;
  headers: ReturnType<typeof apiLanguageHeaders>;
  signal: AbortSignal;
}

interface EmailUpdateSession {
  readonly client: Client | undefined;
  readonly userId: string | undefined;
  readonly reportSessionError: (error: unknown) => void;
}
interface ReadScope {
  session: EmailUpdateSession;
  scope: ProjectEmailUpdateScope;
  locale: Locale;
}

function readKey({
  session,
  scope,
  locale,
  key,
}: ReadScope & { key: readonly unknown[] }) {
  return [
    projectEmailUpdateKey,
    session.userId,
    scope.projectSlugId,
    scope.conversationSlugId,
    displayLanguageCode(locale),
    ...key,
  ] as const;
}

function signedReadFor({ session, locale }: ReadScope) {
  const { client, userId } = session;
  if (!client || !userId) return;
  const headers = apiLanguageHeaders(locale);
  return async <T>({
    load,
    signal,
  }: {
    load: (input: ReadInput) => Promise<T>;
    signal: AbortSignal;
  }) => {
    try {
      const result = await load({ client, headers, signal });
      throwIfAborted(signal);
      if (userId !== session.userId) throw new SessionChangedError();
      return result;
    } catch (error) {
      if (!signal.aborted && userId === session.userId)
        session.reportSessionError(error);
      throw error;
    }
  };
}
const emailReadOptions = {
  ...safeReadRetry,
  staleTime: 15_000,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
} as const;

function projectEmailUpdateRead<T>({
  session,
  scope,
  locale,
  key,
  load,
}: ReadScope & {
  key: readonly unknown[];
  load?: (input: ReadInput) => Promise<T>;
}) {
  const read = signedReadFor({ session, scope, locale });
  return {
    queryKey: readKey({ session, scope, locale, key }),
    meta: { privateResultsUserId: session.userId },
    queryFn:
      read && load
        ? ({ signal }: { signal: AbortSignal }) => read({ load, signal })
        : skipToken,
    ...emailReadOptions,
  } as const;
}

export function projectEmailWorkspaceOptions({
  enabled,
  suggestedConversationSlugId,
  ...context
}: ReadScope & { enabled: boolean; suggestedConversationSlugId?: string }) {
  return queryOptions({
    ...projectEmailUpdateRead({
      ...context,
      key: ["workspace", suggestedConversationSlugId],
      load: enabled
        ? async (input) =>
            (
              await postApiV1ProjectManageEmailUpdateWorkspace({
                ...input,
                body: { ...context.scope, suggestedConversationSlugId },
                throwOnError: true,
              })
            ).data
        : undefined,
    }),
    staleTime: ({ state }) =>
      state.data?.success === false ? 0 : emailReadOptions.staleTime,
  });
}

export function projectEmailEstimateOptions({
  conversationSlugIds,
  ...context
}: ReadScope & { conversationSlugIds: string[] | undefined }) {
  return projectEmailUpdateRead({
    ...context,
    key: ["estimate", conversationSlugIds],
    load: conversationSlugIds
      ? async (input) =>
          (
            await postApiV1ProjectManageEmailUpdateEstimate({
              ...input,
              body: { ...context.scope, conversationSlugIds },
              throwOnError: true,
            })
          ).data
      : undefined,
  });
}

export function projectEmailTestStatusOptions({
  testAttemptId,
  ...context
}: ReadScope & { testAttemptId: string | undefined }) {
  return projectEmailUpdateRead({
    ...context,
    key: ["test-status", testAttemptId],
    load: testAttemptId
      ? async (input) =>
          (
            await postApiV1ConversationEmailUpdateTestStatus({
              ...input,
              body: { testAttemptId },
              throwOnError: true,
            })
          ).data
      : undefined,
  });
}

function firstCursor(): HistoryCursor {
  return undefined;
}

export function projectEmailHistoryListOptions({
  enabled,
  ...context
}: ReadScope & { enabled: boolean }) {
  const read = enabled ? signedReadFor(context) : undefined;
  return {
    queryKey: readKey({ ...context, key: ["history-list"] }),
    meta: { privateResultsUserId: context.session.userId },
    ...emailReadOptions,
    initialPageParam: firstCursor(),
    getNextPageParam: (last: HistoryList): HistoryCursor =>
      last.success ? last.nextCursor : undefined,
    queryFn: read
      ? ({
          signal,
          pageParam,
        }: {
          signal: AbortSignal;
          pageParam: HistoryCursor;
        }) =>
          read({
            signal,
            load: async (input) =>
              (
                await postApiV1ProjectManageEmailUpdateHistoryList({
                  ...input,
                  body: { ...context.scope, cursor: pageParam },
                  throwOnError: true,
                })
              ).data,
          })
      : skipToken,
  } as const;
}

export function projectEmailHistoryDetailOptions({
  updateSlugId,
  reconcile = false,
  ...context
}: ReadScope & { updateSlugId: string | undefined; reconcile?: boolean }) {
  return {
    ...projectEmailUpdateRead({
      ...context,
      key: [reconcile ? "send-recovery" : "history-detail", updateSlugId],
      load: updateSlugId
        ? async (input) =>
            (
              await postApiV1ProjectManageEmailUpdateHistoryDetail({
                ...input,
                body: { ...context.scope, updateSlugId },
                throwOnError: true,
              })
            ).data
        : undefined,
    }),
    staleTime: reconcile ? 0 : emailReadOptions.staleTime,
  };
}

export function projectEmailHistoryPreviewOptions({
  updateSlugId,
  ...context
}: ReadScope & { updateSlugId: string | undefined }) {
  return projectEmailUpdateRead({
    ...context,
    key: ["history-preview", updateSlugId],
    load: updateSlugId
      ? async (input) =>
          (
            await postApiV1ProjectManageEmailUpdateHistoryPreview({
              ...input,
              body: {
                ...context.scope,
                updateSlugId,
                language: displayLanguageCode(context.locale),
              },
              throwOnError: true,
            })
          ).data
      : undefined,
  });
}

function emailBodyHtml(text: string) {
  return `<p>${text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r\n?|\n/g, "<br>")}</p>`;
}

/** Every operation in an open review keeps its original management scope. */
export function projectEmailUpdateActions({
  client,
  scope,
  locale,
}: {
  client: Client;
  scope: ProjectEmailUpdateScope;
  locale: Locale;
}) {
  const options = {
    client,
    headers: apiLanguageHeaders(locale),
    throwOnError: true,
  } as const;
  return {
    async prepare({
      subject,
      body,
      conversationSlugIds,
    }: {
      subject: string;
      body: string;
      conversationSlugIds: string[];
    }) {
      return (
        await postApiV1ProjectManageEmailUpdatePrepare({
          ...options,
          body: {
            ...scope,
            subject,
            bodyHtml: emailBodyHtml(body),
            conversationSlugIds,
          },
        })
      ).data;
    },
    async test({
      updateSlugId,
      requestId,
    }: {
      updateSlugId: string;
      requestId: string;
    }) {
      return (
        await postApiV1ProjectManageEmailUpdateTest({
          ...options,
          body: { ...scope, updateSlugId, requestId },
        })
      ).data;
    },
    async cancel(updateSlugId: string) {
      return (
        await postApiV1ProjectManageEmailUpdateCancel({
          ...options,
          body: { ...scope, updateSlugId },
        })
      ).data;
    },
    async send({
      updateSlugId,
      testAttemptId,
      displayedParticipantEstimate,
    }: {
      updateSlugId: string;
      testAttemptId: string;
      displayedParticipantEstimate: number;
    }) {
      return (
        await postApiV1ProjectManageEmailUpdateSend({
          ...options,
          body: {
            ...scope,
            updateSlugId,
            testAttemptId,
            displayedParticipantEstimate,
            contentPolicyAcknowledged: true,
          },
        })
      ).data;
    },
  };
}
