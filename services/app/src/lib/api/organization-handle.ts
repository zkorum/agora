import { queryOptions, skipToken } from "@tanstack/svelte-query";

import { hasHttpStatus } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1OrganizationHandleGet,
  postApiV1OrganizationHandleUpdate,
} from "./generated/sdk.gen.js";
import type { PostApiV1OrganizationHandleUpdateData } from "./generated/types.gen.js";
import {
  cancelMembershipStatus,
  denyOrganizationProfileAccess,
  organizationHandleKey,
} from "./organization-management-cache.js";
import { assertOrganizationReader } from "./organization-read.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export function isOrganizationHandleUnavailable(error: unknown) {
  return hasHttpStatus(error, [401, 403, 404]);
}

export async function saveOrganizationHandle({
  client,
  body,
  getUserId,
}: {
  client: Client;
  body: PostApiV1OrganizationHandleUpdateData["body"];
  getUserId: () => string | undefined;
}) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } = await postApiV1OrganizationHandleUpdate({
    client,
    body,
    throwOnError: true,
  });
  if (userId !== getUserId()) throw new SessionChangedError();
  return data;
}

export function organizationHandleAccess({
  organizationSlugId,
  client,
  getUserId,
  onSessionError,
}: {
  organizationSlugId?: string;
  client?: Client;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
}) {
  const userId = getUserId();
  return queryOptions({
    queryKey: [organizationHandleKey, userId, organizationSlugId],
    meta: { privateResultsUserId: userId },
    queryFn:
      userId && client && organizationSlugId
        ? async ({ signal, client: cache }) => {
            const reader = { userId, getUserId, signal };
            assertOrganizationReader(reader);
            cancelMembershipStatus({ cache, userId, organizationSlugId });
            try {
              const { data } = await postApiV1OrganizationHandleGet({
                client,
                signal,
                body: { organizationSlugId },
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              return data;
            } catch (error) {
              assertOrganizationReader(reader);
              onSessionError(error);
              if (
                isOrganizationHandleUnavailable(error) ||
                hasHttpStatus(error, 400)
              ) {
                denyOrganizationProfileAccess({
                  cache,
                  userId,
                  organizationSlugId,
                  except: organizationHandleKey,
                });
                return null;
              }
              throw error;
            }
          }
        : skipToken,
    staleTime: 0,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}
