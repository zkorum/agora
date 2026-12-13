import {
  type QueryClient,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import {
  organizationInvitationReviewRequest,
  organizationInvitationSlugId,
} from "../../../../shared/src/types/organization-roster.js";
import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1OrganizationInvitationsReceived,
  postApiV1OrganizationInvitationsRespond,
  postApiV1OrganizationInvitationsReview,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1OrganizationInvitationsReceivedResponse,
  PostApiV1OrganizationInvitationsRespondData,
  PostApiV1OrganizationInvitationsReviewResponse,
} from "./generated/types.gen.js";
import { organizationMembershipsKey } from "./organization-management-cache.js";
import { assertOrganizationReader } from "./organization-read.js";
import { safeReadRetry } from "./safe-read-retry.js";

const organizationInvitationReviewKey = "organization-invitation-review";
const receivedInvitationKey = "organization-invitations-received";
export type OrganizationInvitationReview =
  PostApiV1OrganizationInvitationsReviewResponse;
type Received = PostApiV1OrganizationInvitationsReceivedResponse;

interface InvitationScope {
  session: {
    readonly client: Client | undefined;
    readonly userId: string | undefined;
    readonly reportSessionError: (error: unknown) => void;
  };
  locale: Locale;
}

export function removeReceivedInvitation({
  cache,
  userId,
  invitationSlugId,
}: {
  cache: QueryClient;
  userId: string;
  invitationSlugId: string | undefined;
}) {
  const lists = { queryKey: [receivedInvitationKey, userId] };
  void cache.cancelQueries(lists);
  if (!invitationSlugId) {
    // A denied historical UUID may refer to any cached slug.
    void cache.resetQueries(lists);
    return;
  }
  cache.setQueriesData<Received | null>(
    lists,
    (previous) =>
      previous && {
        invitations: previous.invitations.filter(
          (row) => row.invitationSlugId !== invitationSlugId,
        ),
      },
  );
  void cache.invalidateQueries(lists);
}

export function receivedOrganizationInvitationsOptions({
  session,
  locale,
}: InvitationScope) {
  const { client, userId } = session;
  const headers = apiLanguageHeaders(locale);
  const language = headers["Accept-Language"];
  const prefix = [receivedInvitationKey, userId];
  return queryOptions({
    queryKey: [...prefix, language],
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId
        ? async ({ client: cache, signal }) => {
            const reader = { userId, getUserId: () => session.userId, signal };
            assertOrganizationReader(reader);
            let result: Received | null;
            try {
              const { data } = await postApiV1OrganizationInvitationsReceived({
                client,
                body: {},
                headers,
                signal,
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              result = data;
            } catch (error) {
              assertOrganizationReader(reader);
              session.reportSessionError(error);
              if (!hasHttpStatus(error, [401, 403, 404])) throw error;
              result = null;
            }

            const pending = new Set(
              result?.invitations.map((row) => row.invitationSlugId),
            );
            const otherLanguages = {
              queryKey: prefix,
              predicate: ({ queryKey }) => queryKey.at(-1) !== language,
            } satisfies QueryFilters;
            void cache.cancelQueries(otherLanguages);
            cache.setQueriesData<Received | null>(
              otherLanguages,
              (previous) =>
                result &&
                previous && {
                  invitations: previous.invitations.filter((row) =>
                    pending.has(row.invitationSlugId),
                  ),
                },
            );
            // Pending review entries can include a private email address.
            // A missing invitation is not proof of acceptance or decline.
            const reviews = {
              queryKey: [organizationInvitationReviewKey, userId],
            };
            for (const [
              queryKey,
              review,
            ] of cache.getQueriesData<OrganizationInvitationReview>(reviews)) {
              if (
                review?.status !== "pending" ||
                pending.has(review.invitationSlugId)
              )
                continue;
              void cache.resetQueries({ queryKey, exact: true });
            }
            return result;
          }
        : skipToken,
    ...safeReadRetry,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}

// PostgreSQL UUIDs are case-insensitive; current invitation slugs are not.
const referenceKey = (reference: string) =>
  organizationInvitationSlugId.safeParse(reference).success
    ? reference
    : reference.toLowerCase();

// A UUID denial carries no identifiers. An authorized read in any language
// may already have linked the delivered URL to its current slug.
function cachedInvitationSlugId({
  cache,
  userId,
  deliveredKey,
}: {
  cache: QueryClient;
  userId: string;
  deliveredKey: string;
}) {
  const slug = organizationInvitationSlugId.safeParse(deliveredKey);
  if (slug.success) return slug.data;
  for (const [, review] of cache.getQueriesData<OrganizationInvitationReview>({
    queryKey: [organizationInvitationReviewKey, userId, deliveredKey],
  })) {
    if (review && review.status !== "unavailable")
      return review.invitationSlugId;
  }
  return undefined;
}

export async function respondToOrganizationInvitation({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1OrganizationInvitationsRespondData["body"];
}) {
  const { data } = await postApiV1OrganizationInvitationsRespond({
    client,
    body,
    throwOnError: true,
  });
  if (data.status !== (body.decision === "accept" ? "accepted" : "declined"))
    throw new ApiRequestError({ kind: "invalid-response" });
  return data.status;
}

export function organizationInvitationViews({
  cache,
  userId,
  invitationReference,
  invitationSlugId,
}: {
  cache: QueryClient;
  userId: string;
  invitationReference: string;
  invitationSlugId: string;
}) {
  const deliveredKey = referenceKey(invitationReference);
  return {
    queryKey: [organizationInvitationReviewKey, userId],
    predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => {
      const reference = queryKey[2];
      if (reference === deliveredKey || reference === invitationSlugId)
        return true;
      const cached = cache.getQueryData<OrganizationInvitationReview>(queryKey);
      return (
        cached !== undefined &&
        cached.status !== "unavailable" &&
        cached.invitationSlugId === invitationSlugId
      );
    },
  };
}

export function organizationInvitationReviewOptions({
  session,
  invitationReference,
  locale,
}: InvitationScope & { invitationReference: string }) {
  const { client, userId } = session;
  const deliveredKey = referenceKey(invitationReference);
  const headers = apiLanguageHeaders(locale);
  const request = organizationInvitationReviewRequest.safeParse({
    invitationReference,
  });
  return queryOptions({
    meta: { privateResultsUserId: userId },
    queryKey: [
      organizationInvitationReviewKey,
      userId,
      deliveredKey,
      headers["Accept-Language"],
    ],
    queryFn:
      client && userId
        ? async ({
            client: cache,
            signal,
            queryKey,
          }): Promise<OrganizationInvitationReview> => {
            const reader = { userId, getUserId: () => session.userId, signal };
            assertOrganizationReader(reader);
            if (!request.success) return { status: "unavailable" };
            const previous =
              cache.getQueryData<OrganizationInvitationReview>(queryKey);
            const updateOtherViews = (
              outcome: Exclude<
                OrganizationInvitationReview,
                { status: "pending" }
              >,
            ) => {
              const slugId =
                outcome.status === "accepted"
                  ? outcome.invitationSlugId
                  : cachedInvitationSlugId({ cache, userId, deliveredKey });
              removeReceivedInvitation({
                cache,
                userId,
                invitationSlugId: slugId,
              });
              const views = organizationInvitationViews({
                cache,
                userId,
                invitationReference,
                invitationSlugId: slugId ?? invitationReference,
              });
              const otherViews = {
                queryKey: views.queryKey,
                predicate: (query: { queryKey: readonly unknown[] }) =>
                  query.queryKey !== queryKey && views.predicate(query),
              };
              void cache.cancelQueries(otherViews);
              cache.removeQueries({ ...otherViews, type: "inactive" });
              cache.setQueriesData<OrganizationInvitationReview>(
                otherViews,
                outcome,
              );
              // On the first read of a historical URL there may be no known
              // mapping. Discard possible inactive aliases rather than showing
              // their cached private details on Back during an outage.
              if (!slugId)
                cache.removeQueries({
                  queryKey: views.queryKey,
                  type: "inactive",
                  predicate: ({ queryKey: [, , reference] }) =>
                    organizationInvitationSlugId.safeParse(reference).success,
                });
            };
            try {
              const { data } = await postApiV1OrganizationInvitationsReview({
                client,
                body: request.data,
                headers,
                signal,
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              if (data.status !== "pending") updateOtherViews(data);
              if (data.status === "accepted" && previous?.status !== "accepted")
                void cache.invalidateQueries({
                  queryKey: organizationMembershipsKey(userId),
                });
              return data;
            } catch (error) {
              assertOrganizationReader(reader);
              session.reportSessionError(error);
              if (hasHttpStatus(error, [401, 403, 404])) {
                updateOtherViews({ status: "unavailable" });
                return { status: "unavailable" };
              }
              throw error;
            }
          }
        : skipToken,
    ...safeReadRetry,
    refetchOnWindowFocus: true,
    refetchOnReconnect: "always",
  });
}
