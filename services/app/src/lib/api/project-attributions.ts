import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { generateRandomSlugId } from "../../../../shared/src/slugId.js";
import { projectOrganizationAttributionRoleValues } from "../../../../shared/src/types/project.js";
import type {
  ProjectAttributionEditState,
  SaveProjectAttributionsRequest,
} from "../../../../shared/src/types/project-attributions.js";
import { ApiRequestError } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementAttributionsOrganizations,
  postApiV1ProjectManagementAttributionsRead,
  postApiV1ProjectManagementAttributionsSave,
  postApiV1ProjectManagementAttributionsUpload,
} from "./generated/sdk.gen.js";
import type { PostApiV1ProjectManagementAttributionsOrganizationsResponse } from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type OrganizationChoice =
  PostApiV1ProjectManagementAttributionsOrganizationsResponse["organizations"][number];

// Either an explicit credit edit or a change of owners can change these pages.
export function refreshPublicProjectCredits(cache: QueryClient) {
  for (const key of [
    "participant-project-page",
    "explore-projects",
    "organization-pages",
  ]) {
    void cache.cancelQueries({ queryKey: [key] });
    void cache.invalidateQueries({ queryKey: [key] });
  }
}

interface ReadScope {
  client: Client | undefined;
  projectSlugId: string;
  enabled: boolean;
  queryKey: readonly unknown[];
  verifyScope: (signal: AbortSignal) => void;
  onError: (error: unknown) => boolean;
}

export function projectAttributionOptions({
  client,
  projectSlugId,
  enabled,
  queryKey,
  verifyScope,
  onError,
}: ReadScope) {
  return queryOptions({
    queryKey,
    enabled: enabled && !!client,
    gcTime: 0,
    ...safeReadRetry,
    refetchOnReconnect: true,
    queryFn: async ({
      signal,
    }): Promise<ProjectAttributionEditState | null> => {
      verifyScope(signal);
      if (!client) throw new SessionChangedError();
      try {
        const { data } = await postApiV1ProjectManagementAttributionsRead({
          client,
          body: { projectSlugId },
          signal,
          throwOnError: true,
        });
        verifyScope(signal);
        return data;
      } catch (error) {
        verifyScope(signal);
        if (onError(error)) return null;
        throw error;
      }
    },
  });
}

export function projectAttributionOrganizationOptions({
  client,
  projectSlugId,
  enabled,
  queryKey,
  verifyScope,
  onError,
  language,
  query,
}: ReadScope & { language: Locale; query: string }) {
  return infiniteQueryOptions({
    queryKey: [...queryKey, language, query],
    enabled: enabled && !!client,
    gcTime: 0,
    ...safeReadRetry,
    refetchOnReconnect: true,
    initialPageParam: undefined,
    getNextPageParam: (
      last: PostApiV1ProjectManagementAttributionsOrganizationsResponse,
    ): string | undefined => last.next,
    queryFn: async ({
      pageParam,
      signal,
    }: {
      pageParam: string | undefined;
      signal: AbortSignal;
    }) => {
      verifyScope(signal);
      if (!client) throw new SessionChangedError();
      try {
        const { data } =
          await postApiV1ProjectManagementAttributionsOrganizations({
            client,
            body: { projectSlugId, query, after: pageParam },
            headers: apiLanguageHeaders(language),
            signal,
            throwOnError: true,
          });
        verifyScope(signal);
        return data;
      } catch (error) {
        verifyScope(signal);
        onError(error);
        throw error;
      }
    },
  });
}

export async function saveProjectAttributions({
  client,
  body,
  baseline,
  signal,
}: {
  client: Client;
  body: SaveProjectAttributionsRequest;
  baseline: ProjectAttributionEditState;
  signal: AbortSignal;
}) {
  const { data } = await postApiV1ProjectManagementAttributionsSave({
    client,
    body,
    signal,
    throwOnError: true,
  });
  return projectAttributionsMatch({ saved: data, body, baseline })
    ? data
    : undefined;
}

export async function stageProjectAttributionImage({
  client,
  projectSlugId,
  file,
  signal,
}: {
  client: Client;
  projectSlugId: string;
  signal: AbortSignal;
  file: File;
}) {
  const assetSlugId = generateRandomSlugId(16);
  const { data } = await postApiV1ProjectManagementAttributionsUpload({
    client,
    body: { projectSlugId, assetSlugId, file },
    signal,
    throwOnError: true,
  });
  if (data.assetSlugId !== assetSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
  return assetSlugId;
}

type Credit = ProjectAttributionEditState["attributions"][number];
type ExternalCredit = Extract<Credit, { source: "external" }>;
export type EditableProjectAttribution =
  | Exclude<Credit, ExternalCredit>
  | (Omit<ExternalCredit, "defaultLanguageCode"> & {
      defaultLanguageCode: ExternalCredit["defaultLanguageCode"] | undefined;
    });

// The API returns role groups in database order and name variants in
// language order. Preserve the submitted order within each role.
export function canonicalProjectAttributions(
  credits: readonly EditableProjectAttribution[],
) {
  return JSON.stringify(
    projectOrganizationAttributionRoleValues.map((role) =>
      credits
        .filter((credit) => credit.role === role)
        .map((credit) => {
          const identity = [credit.attributionSlugId, credit.source];
          return credit.source === "organization"
            ? [...identity, credit.organizationSlugId]
            : [
                ...identity,
                credit.defaultLanguageCode,
                credit.displayName,
                credit.description,
                credit.websiteUrl,
                credit.imageAssetSlugId ?? credit.imageUrl,
                [...credit.localizations]
                  .sort((a, b) => a.languageCode.localeCompare(b.languageCode))
                  .map(({ languageCode, displayName }) => [
                    languageCode,
                    displayName,
                  ]),
              ];
        }),
    ),
  );
}

export function projectAttributionsMatch({
  saved,
  body,
  baseline,
}: {
  saved: ProjectAttributionEditState;
  body: SaveProjectAttributionsRequest;
  baseline: ProjectAttributionEditState;
}) {
  const originals = new Map(
    baseline.attributions.map((credit) => [credit.attributionSlugId, credit]),
  );
  const expected = body.attributions.map((credit): Credit => {
    if (credit.source === "organization") return { ...credit, displayName: "" };
    const { imageChange, ...text } = credit;
    const previous = originals.get(credit.attributionSlugId);
    if (imageChange?.kind === "replace")
      return { ...text, imageAssetSlugId: imageChange.assetSlugId };
    if (!imageChange && previous?.source === "external")
      return {
        ...text,
        imageAssetSlugId: previous.imageAssetSlugId,
        imageUrl: previous.imageUrl,
      };
    return text;
  });
  return (
    canonicalProjectAttributions(saved.attributions) ===
    canonicalProjectAttributions(expected)
  );
}
