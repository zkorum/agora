import { expect, it, vi } from "vitest";

import { ApiRequestError } from "./api-request-error.js";
import { stageImages } from "./stage-images.js";

it("reuses a successful upload when the other image needs a retry", async () => {
  const logo = new File([], "logo.png");
  const cover = new File([], "cover.png");
  const upload = vi
    .fn<(file: File) => Promise<string>>()
    .mockRejectedValueOnce(new ApiRequestError({ kind: "network" }))
    .mockResolvedValueOnce("cover-id")
    .mockResolvedValueOnce("logo-id");
  const stagedAssets = new WeakMap<File, string>();
  const options = {
    files: [logo, cover],
    stagedAssets,
    upload,
    verifyScope: vi.fn(),
  };
  await expect(stageImages(options)).rejects.toThrow(ApiRequestError);
  await stageImages(options);
  expect(upload.mock.calls).toEqual([[logo], [cover], [logo]]);
  expect(stagedAssets.get(cover)).toBe("cover-id");
  expect(stagedAssets.get(logo)).toBe("logo-id");
});

it("reports lost access without waiting for a stalled sibling upload", async () => {
  const pending = Promise.withResolvers<string>();
  const denial = new ApiRequestError({
    kind: "http",
    status: 403,
    retryAfter: null,
  });
  const logo = new File([], "logo.png");
  const cover = new File([], "cover.png");
  const stagedAssets = new WeakMap<File, string>();
  const result = stageImages({
    files: [logo, cover],
    stagedAssets,
    verifyScope: vi.fn(),
    upload: async (file) => {
      if (file === cover) throw denial;
      return await pending.promise;
    },
  });
  await expect(result).rejects.toBe(denial);
  pending.resolve("late");
  await pending.promise;
  expect(stagedAssets.has(logo)).toBe(false);
});
