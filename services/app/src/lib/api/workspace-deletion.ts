import {
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";
import { z } from "zod";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { projectSlugIdSchema } from "../../../../shared/src/types/project-links.js";
import {
  shortSlugIdSchema,
  zodSlugId,
} from "../../../../shared/src/types/zod-slug-id.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementDeletionConfirm,
  postApiV1ProjectManagementDeletionRead,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ProjectManagementDeletionReadData,
  PostApiV1ProjectManagementDeletionReadResponse,
} from "./generated/types.gen.js";
import { clearUnavailableActivities } from "./management-activity-cache.js";
import {
  projectManagementListKey,
  projectManagementSettingsKey,
  removeUnavailableProjectFromLists,
} from "./project-management-cache.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type DeletionTarget =
  PostApiV1ProjectManagementDeletionReadData["body"]["target"];
export type DeletionReview = PostApiV1ProjectManagementDeletionReadResponse;
const deletionOutcomeKey = "workspace-deletion-outcome";
const pendingDeletionTarget = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("project"),
    projectSlugId: projectSlugIdSchema,
  }),
  z.strictObject({
    kind: z.literal("conversation"),
    projectSlugId: projectSlugIdSchema,
    conversationSlugId: zodSlugId,
  }),
  z.strictObject({
    kind: z.literal("draft"),
    projectSlugId: projectSlugIdSchema,
    draftSlugId: shortSlugIdSchema,
  }),
]);

export function parsePendingDeletion(value: string) {
  const parsed = pendingDeletionTarget.safeParse(JSON.parse(value));
  return parsed.data;
}

export async function confirmDeletion({
  client,
  locale,
  target,
  reviewToken,
}: {
  client: Client;
  locale: Locale;
  target: DeletionTarget;
  reviewToken: string;
}) {
  return await postApiV1ProjectManagementDeletionConfirm({
    client,
    headers: apiLanguageHeaders(locale),
    body: { target, reviewToken },
    throwOnError: true,
  });
}

export function deletionReviewOptions({
  client,
  userId,
  target,
  locale,
  current,
  onSessionError,
  checkingOutcome = false,
}: {
  client: Client | undefined;
  userId: string;
  target: DeletionTarget;
  locale: Locale;
  current: () => boolean;
  onSessionError: (error: unknown) => void;
  checkingOutcome?: boolean;
}) {
  const queryKey = [
    // Both a removed project and a revoked membership disappear from the
    // management list. Its cache eviction must not settle an outcome read.
    checkingOutcome ? deletionOutcomeKey : projectManagementSettingsKey,
    userId,
    target.projectSlugId,
    "deletion",
    target,
    locale,
  ];
  return queryOptions({
    queryKey,
    meta: { privateResultsUserId: userId },
    ...safeReadRetry,
    staleTime: 0,
    queryFn: !client
      ? skipToken
      : async ({ signal, client: cache }) => {
          try {
            const { data } = await postApiV1ProjectManagementDeletionRead({
              client,
              signal,
              headers: apiLanguageHeaders(locale),
              body: { target },
              throwOnError: true,
            });
            throwIfAborted(signal);
            if (!current()) throw new SessionChangedError();
            return data;
          } catch (error) {
            if (signal.aborted || !current()) throw error;
            onSessionError(error);
            // A published draft is no longer discardable (409). Retrying this
            // read cannot make it a draft again.
            if (!(
              hasHttpStatus(error, [401, 403, 404]) ||
              (target.kind === "draft" && hasHttpStatus(error, 409))
            ))
              throw error;
            // The Settings observer and a post-write outcome read use distinct
            // prefixes. Neither should retain an older authorized review.
            for (const prefix of [
              projectManagementSettingsKey,
              deletionOutcomeKey,
            ]) {
              const otherReads = {
                queryKey: [prefix, ...queryKey.slice(1, -1)],
                predicate: (q: { queryKey: readonly unknown[] }) =>
                  prefix !== queryKey[0] || q.queryKey.at(-1) !== locale,
              };
              void cache.cancelQueries(otherReads);
              cache.setQueriesData(otherReads, null);
            }
            return null;
          }
        },
  });
}

export async function refreshAfterRemoval({
  cache,
  userId,
  target,
}: {
  cache: QueryClient;
  userId: string;
  target: DeletionTarget;
}) {
  const id =
    target.kind === "draft"
      ? target.draftSlugId
      : target.kind === "conversation"
        ? target.conversationSlugId
        : target.projectSlugId;
  // Discard all language variants, including public activity bookmarks. A
  // returning reader must not briefly see the removed title or results.
  const affected = {
    predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
      queryKey.includes(id) ||
      (target.kind !== "draft" && queryKey[0] === "participant-project-page"),
  };
  if (target.kind === "project") {
    const unavailable = (id: string) => id === target.projectSlugId;
    clearUnavailableActivities({
      cache,
      userId,
      unavailable,
      moderationUnavailable: unavailable,
    });
  }
  await cache.cancelQueries(affected);
  cache.removeQueries({ ...affected, type: "inactive" });
  void cache.resetQueries({ ...affected, type: "active" });
  if (target.kind === "project")
    removeUnavailableProjectFromLists({
      cache,
      userId,
      projectSlugId: target.projectSlugId,
    });
  void cache.invalidateQueries({
    queryKey: [projectManagementListKey, userId],
  });
  void cache.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey[1] === userId && queryKey.includes(target.projectSlugId),
  });
}
