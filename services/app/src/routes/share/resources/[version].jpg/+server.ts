import { readFile } from "node:fs/promises";

import { error } from "@sveltejs/kit";

import { resourceCovers } from "$server/landing/resource-preview.js";
import { renderShareImage } from "$server/render-share-image.js";

import type { RequestHandler } from "./$types.js";

export const prerender = true;
export const entries = () =>
  Array.from(resourceCovers.keys(), (version) => ({ version }));

export const GET: RequestHandler = async ({ params }) => {
  const file = resourceCovers.get(params.version);
  if (!file) error(404);
  const image = await renderShareImage({
    kind: "article",
    gradient: "sky",
    source: await readFile(file),
  });
  return new Response(new Uint8Array(image), {
    headers: { "content-type": "image/jpeg" },
  });
};
