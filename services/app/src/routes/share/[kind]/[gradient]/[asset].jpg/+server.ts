import { error } from "@sveltejs/kit";

import { renderShareImage } from "$server/render-share-image.js";
import { mediaUrl, shareImageParams } from "$server/share-image.js";

import type { RequestHandler } from "./$types.js";

async function loadAsset({
  asset,
  request,
  fetch,
}: {
  asset: string;
  request: Request;
  fetch: typeof globalThis.fetch;
}) {
  const url = mediaUrl(asset);
  if (!url) return;
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(3500)]),
  });
  if (response.status === 429 || response.status >= 500) error(503);
  if (!response.ok || !response.body) return;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 8_000_000) return;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export const GET: RequestHandler = async ({ params, request, fetch }) => {
  const parsed = shareImageParams.safeParse(params);
  if (!parsed.success) error(404);
  const { kind, gradient, asset } = parsed.data;
  if (kind === "organization" && (asset === "none" || gradient !== "sky"))
    error(404);
  let image;
  try {
    const source =
      asset === "none" ? undefined : await loadAsset({ asset, request, fetch });
    if (asset === "none" || source)
      image = await renderShareImage({ kind, gradient, source });
  } catch {
    error(503);
  }
  if (!image) error(404);
  return new Response(new Uint8Array(image), {
    headers: { "content-type": "image/jpeg", "x-robots-tag": "noindex" },
  });
};
