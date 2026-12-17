import type {
  ExportDownload,
  ExportOptions,
} from "#lib/api/conversation-exports.js";

import spreadsheetUrl from "./export-samples/activity.xlsx?url&inline";
import packageUrl from "./export-samples/activity-data.zip?url&inline";

function artifact({
  fileName,
  downloadUrl,
}: Pick<ExportDownload, "fileName" | "downloadUrl">) {
  // Both assets are trusted Vite-inlined binary data URLs.
  return {
    fileName,
    downloadUrl,
    fileSize: atob(downloadUrl.slice(downloadUrl.indexOf(",") + 1)).length,
  };
}

export const samples = {
  xlsx: artifact({ fileName: "activity.xlsx", downloadUrl: spreadsheetUrl }),
  parquet: artifact({ fileName: "activity-data.zip", downloadUrl: packageUrl }),
} satisfies Record<
  ExportOptions["format"],
  Omit<ExportDownload, "urlExpiresAt">
>;
