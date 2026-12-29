import { queryOptions, skipToken } from "@tanstack/svelte-query";

import { generateRandomSlugId } from "../../../../shared/src/slugId.js";
import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1OrganizationProfileEditGet,
  postApiV1OrganizationProfileEditSave,
  postApiV1OrganizationProfileEditUpload,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1OrganizationProfileEditGetResponse,
  PostApiV1OrganizationProfileEditSaveData,
} from "./generated/types.gen.js";
import {
  cancelMembershipStatus,
  denyOrganizationProfileAccess,
  organizationProfileEditKey,
} from "./organization-management-cache.js";
import { assertOrganizationReader } from "./organization-read.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type OrganizationProfileEdit =
  PostApiV1OrganizationProfileEditGetResponse;
export type OrganizationProfileSave =
  PostApiV1OrganizationProfileEditSaveData["body"];
export type OrganizationProfileText = OrganizationProfileEdit["original"];
export type OrganizationProfileLocalization =
  OrganizationProfileEdit["localizations"][number];
export type OrganizationProfileImageField = "logo" | "cover";

export function isOrganizationProfileDenied(error: unknown) {
  return hasHttpStatus(error, [401, 403, 404]);
}

export async function stageOrganizationProfileImage({
  client,
  organizationSlugId,
  purpose,
  file,
  signal,
}: {
  client: Client;
  organizationSlugId: string;
  purpose: OrganizationProfileImageField;
  file: File;
  signal: AbortSignal;
}) {
  const assetSlugId = generateRandomSlugId(16);
  const { data } = await postApiV1OrganizationProfileEditUpload({
    client,
    body: { organizationSlugId, assetSlugId, purpose, file },
    signal,
    throwOnError: true,
  });
  if (data.assetSlugId !== assetSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
  return assetSlugId;
}

export async function saveOrganizationProfile({
  client,
  body,
  getUserId,
  signal,
}: {
  client: Client;
  body: OrganizationProfileSave;
  getUserId: () => string | undefined;
  signal: AbortSignal;
}) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } = await postApiV1OrganizationProfileEditSave({
    client,
    body,
    signal,
    throwOnError: true,
  });
  if (getUserId() !== userId) throw new SessionChangedError();
  if (!matchesOrganizationProfileSave({ profile: data, submitted: body }))
    throw new ApiRequestError({ kind: "invalid-response" });
  return data;
}

export function organizationProfileEditOptions({
  organizationSlugId,
  client,
  getUserId,
  onSessionError,
}: {
  organizationSlugId: string;
  client?: Client;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
}) {
  const userId = getUserId();
  return queryOptions({
    queryKey: [organizationProfileEditKey, userId, organizationSlugId],
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId
        ? async ({ signal, client: cache }) => {
            const reader = { userId, getUserId, signal };
            assertOrganizationReader(reader);
            cancelMembershipStatus({ cache, userId, organizationSlugId });
            try {
              const { data } = await postApiV1OrganizationProfileEditGet({
                client,
                body: { organizationSlugId },
                signal,
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              return data;
            } catch (error) {
              assertOrganizationReader(reader);
              onSessionError(error);
              if (
                isOrganizationProfileDenied(error) ||
                hasHttpStatus(error, 400)
              ) {
                denyOrganizationProfileAccess({
                  cache,
                  userId,
                  organizationSlugId,
                  except: organizationProfileEditKey,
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

export function sameOrganizationProfileText({
  left,
  right,
}: {
  left: OrganizationProfileText;
  right: OrganizationProfileText;
}) {
  return (
    left.displayName === right.displayName &&
    left.description === right.description
  );
}

// Compare the submitted patch, not just the revision: another writer could
// have advanced it, and two files with the same name are not the same asset.
function matchesOrganizationProfileSave({
  profile,
  submitted,
}: {
  profile: OrganizationProfileEdit;
  submitted: OrganizationProfileSave;
}) {
  return (
    (submitted.websiteUrl === undefined ||
      submitted.websiteUrl === (profile.websiteUrl ?? "")) &&
    (!submitted.original ||
      sameOrganizationProfileText({
        left: submitted.original,
        right: profile.original,
      })) &&
    (!submitted.localizations ||
      submitted.localizations.every((translation) =>
        profile.localizations.some(
          (saved) =>
            saved.languageCode === translation.languageCode &&
            sameOrganizationProfileText({ left: translation, right: saved }),
        ),
      )) &&
    (["logo", "cover"] satisfies OrganizationProfileImageField[]).every(
      (field) => {
        const change = submitted[field];
        if (!change) return true;
        return change.kind === "remove"
          ? profile[field] === undefined
          : profile[field]?.assetSlugId === change.assetSlugId;
      },
    )
  );
}
