import type {
  PostApiV1ConversationExportHistoryResponse,
  PostApiV1ConversationExportReadinessResponse,
  PostApiV1ConversationExportRequestData,
  PostApiV1ConversationExportRequestResponse,
  PostApiV1ConversationExportStatusResponse,
} from "./generated/types.gen.js";

export type ExportOptions =
  PostApiV1ConversationExportRequestData["body"]["options"];
export type ExportDownload = NonNullable<
  Extract<
    PostApiV1ConversationExportStatusResponse,
    { status: "completed" }
  >["bundle"]
>;

/** Export requests and downloads for the current requester and one activity. */
export interface ConversationExports {
  readonly sample: boolean;
  acceptsDownload(file: ExportDownload): boolean;
  readiness(): Promise<PostApiV1ConversationExportReadinessResponse>;
  request(
    options: ExportOptions,
  ): Promise<PostApiV1ConversationExportRequestResponse>;
  history(): Promise<PostApiV1ConversationExportHistoryResponse>;
  status(
    exportSlugId: string,
  ): Promise<PostApiV1ConversationExportStatusResponse>;
}
