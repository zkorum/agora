import { infiniteQueryOptions } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";
import { displayLanguageCode } from "$logic/shared/display-language.js";

import { isInlineProjectDocumentContentType } from "../../../../shared/src/projectDocument.js";
import { ApiRequestError } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectDocumentAccess,
  postApiV1ProjectParticipantPageDocumentsFetch,
} from "./generated/sdk.gen.js";
import type { PostApiV1ProjectParticipantPageDocumentsFetchResponse } from "./generated/types.gen.js";
import { readUncachedOutcome, safeReadRetry } from "./safe-read-retry.js";

type DocumentPage = PostApiV1ProjectParticipantPageDocumentsFetchResponse;
export type ProjectDocument = DocumentPage["documents"][number];
export type ProjectDocumentVersion = NonNullable<
  ProjectDocument["versions"][keyof ProjectDocument["versions"]]
>;

export function participantProjectDocumentsOptions({
  client,
  projectAddress,
  expectedIdentity,
  userId,
  locale,
  search,
}: {
  client: Client | undefined;
  projectAddress: string;
  expectedIdentity: string;
  userId: string | undefined;
  locale: Locale;
  search: string;
}) {
  return infiniteQueryOptions({
    queryKey: [
      "participant-project-documents",
      projectAddress,
      expectedIdentity,
      userId,
      locale,
      search,
    ],
    meta: userId ? { privateResultsUserId: userId } : undefined,
    ...safeReadRetry,
    initialPageParam: undefined,
    getNextPageParam: (page: DocumentPage) => page.nextCursor,
    queryFn: async ({
      pageParam,
      signal,
    }: {
      pageParam: string | undefined;
      signal: AbortSignal;
    }) => {
      if (!client) throw new Error("Missing project documents client");
      const { data } = await postApiV1ProjectParticipantPageDocumentsFetch({
        client,
        body: {
          projectAddress,
          expectedIdentity,
          cursor: pageParam,
          search: search || undefined,
        },
        headers: apiLanguageHeaders(locale),
        signal,
        throwOnError: true,
      });
      return data;
    },
  });
}

const documentOrigin: unknown = import.meta.env.VITE_PROJECT_DOCUMENT_ORIGIN;
export const projectDocumentsConfigured = !!documentOrigin;

export function canPreviewProjectDocument(version: ProjectDocumentVersion) {
  const browser: Partial<Navigator> = navigator;
  return (
    isInlineProjectDocumentContentType(version.contentType) &&
    (version.contentType !== "application/pdf" ||
      (browser.pdfViewerEnabled ?? true))
  );
}

export async function accessProjectDocument({
  client,
  projectSlug,
  documentId,
  version,
  mode,
  locale,
  signal,
}: {
  client: Client | undefined;
  projectSlug: string;
  documentId: string;
  version: ProjectDocumentVersion;
  mode: "inline" | "download";
  locale: Locale;
  signal: AbortSignal;
}) {
  if (!client || !projectDocumentsConfigured)
    throw new Error("Project document access is not configured");
  const { data } = await readUncachedOutcome({
    signal,
    read: () =>
      postApiV1ProjectDocumentAccess({
        client,
        body: {
          projectSlug,
          documentId,
          audience: version.audience,
          languageCode: displayLanguageCode(locale),
          mode,
        },
        signal,
        throwOnError: true,
      }),
  });
  const url = new URL(data.url);
  if (
    url.protocol !== "https:" ||
    url.origin !== documentOrigin ||
    url.origin === window.location.origin ||
    url.username ||
    url.password ||
    data.audience !== version.audience ||
    data.contentType !== version.contentType ||
    !(Date.parse(data.expiresAt) > Date.now())
  )
    throw new ApiRequestError({ kind: "invalid-response" });
  return data;
}
