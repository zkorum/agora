import { dev } from "$app/env";

import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationExportHistory,
  postApiV1ConversationExportReadiness,
  postApiV1ConversationExportRequest,
  postApiV1ConversationExportStatus,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationExportHistoryResponse,
  PostApiV1ConversationExportReadinessResponse,
  PostApiV1ConversationExportRequestData,
  PostApiV1ConversationExportRequestResponse,
  PostApiV1ConversationExportStatusResponse,
} from "./generated/types.gen.js";
import { SessionChangedError } from "./session-changed-error.js";

export type ExportOptions =
  PostApiV1ConversationExportRequestData["body"]["options"];
export type ExportDownload = NonNullable<
  Extract<
    PostApiV1ConversationExportStatusResponse,
    { status: "completed" }
  >["bundle"]
>;

/** Export requests and downloads for the current requester and one activity. */
export type ConversationExports = (
  | { readonly sample: true; readonly accountScope?: never }
  | {
      readonly sample: false;
      readonly accountScope: { userId: string; conversationSlugId: string };
    }
) & {
  acceptsDownload(file: ExportDownload): boolean;
  readiness(
    signal?: AbortSignal,
  ): Promise<PostApiV1ConversationExportReadinessResponse>;
  request(
    options: ExportOptions,
  ): Promise<PostApiV1ConversationExportRequestResponse>;
  history(
    signal?: AbortSignal,
  ): Promise<PostApiV1ConversationExportHistoryResponse>;
  status(
    exportSlugId: string,
    signal?: AbortSignal,
  ): Promise<PostApiV1ConversationExportStatusResponse>;
};

export function createSignedConversationExports({
  client,
  userId,
  conversationSlugId,
  getUserId,
  onSessionError,
}: {
  client: Client;
  userId: string;
  conversationSlugId: string;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
}): ConversationExports {
  async function forAccount<T>(
    operation: () => Promise<{ data: T }>,
  ): Promise<T> {
    if (getUserId() !== userId) throw new SessionChangedError();
    try {
      const { data } = await operation();
      if (getUserId() !== userId) throw new SessionChangedError();
      return data;
    } catch (error) {
      if (getUserId() === userId) onSessionError(error);
      throw error;
    }
  }
  return {
    sample: false,
    accountScope: { userId, conversationSlugId },
    acceptsDownload(file) {
      try {
        const address = new URL(file.downloadUrl);
        return (
          !address.username &&
          !address.password &&
          (address.protocol === "https:" ||
            (dev &&
              address.protocol === "http:" &&
              ["localhost", "127.0.0.1", "[::1]"].includes(address.hostname)))
        );
      } catch {
        return false;
      }
    },
    readiness: (signal) =>
      forAccount(() =>
        postApiV1ConversationExportReadiness({
          client,
          signal,
          body: { conversationSlugId, includePermissions: true },
          throwOnError: true,
        }),
      ),
    history: (signal) =>
      forAccount(() =>
        postApiV1ConversationExportHistory({
          client,
          signal,
          body: { conversationSlugId },
          throwOnError: true,
        }),
      ),
    request: (options) =>
      forAccount(() =>
        postApiV1ConversationExportRequest({
          client,
          body: { conversationSlugId, options },
          throwOnError: true,
        }),
      ),
    async status(exportSlugId, signal) {
      const data = await forAccount(() =>
        postApiV1ConversationExportStatus({
          client,
          signal,
          body: { exportSlugId },
          throwOnError: true,
        }),
      );
      if (
        data.conversationSlugId !== conversationSlugId ||
        data.exportSlugId !== exportSlugId
      )
        throw new Error("Export status returned for another resource");
      return data;
    },
  };
}
