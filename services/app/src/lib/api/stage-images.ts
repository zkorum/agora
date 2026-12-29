import { hasHttpStatus } from "./api-request-error.js";

export async function stageImages<Image extends object>({
  files,
  stagedAssets,
  upload,
  verifyScope,
}: {
  files: readonly Image[];
  stagedAssets: WeakMap<Image, string>;
  upload: (image: Image) => Promise<string>;
  verifyScope: () => void;
}) {
  const pending = [...new Set(files)].filter(
    (image) => !stagedAssets.has(image),
  );
  for (let i = 0; i < pending.length; i += 2) {
    verifyScope();
    const results = await Promise.all(
      pending.slice(i, i + 2).map(async (image) => {
        try {
          return { image, assetSlugId: await upload(image) };
        } catch (error) {
          if (hasHttpStatus(error, [401, 403, 404])) throw error;
          return { error };
        }
      }),
    );
    verifyScope();
    for (const result of results) {
      if ("error" in result) continue;
      stagedAssets.set(result.image, result.assetSlugId);
    }
    const failed = results.find((result) => "error" in result);
    if (failed) throw failed.error;
  }
}
