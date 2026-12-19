import { hasHttpStatus } from "./api-request-error.js";

// Keep large multipart requests bounded and reuse confirmed uploads on retry.
export async function stageImages({
  files,
  stagedAssets,
  upload,
  verifyScope,
}: {
  files: readonly File[];
  stagedAssets: WeakMap<File, string>;
  upload: (file: File) => Promise<string>;
  verifyScope: () => void;
}) {
  const pending = [...new Set(files)].filter((file) => !stagedAssets.has(file));
  for (let i = 0; i < pending.length; i += 2) {
    verifyScope();
    const results = await Promise.all(
      pending.slice(i, i + 2).map(async (file) => {
        try {
          return { file, assetSlugId: await upload(file) };
        } catch (error) {
          // Revoke access immediately, even if another upload is stalled.
          if (hasHttpStatus(error, [401, 403, 404])) throw error;
          return { error };
        }
      }),
    );
    verifyScope();
    for (const result of results) {
      if ("error" in result) continue;
      stagedAssets.set(result.file, result.assetSlugId);
    }
    const failed = results.find((result) => "error" in result);
    if (failed) throw failed.error;
  }
}
