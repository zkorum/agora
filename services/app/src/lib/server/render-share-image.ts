import sharp, { type OverlayOptions } from "sharp";
import type { z } from "zod";

import gathering from "#lib/assets/agora/project-detail/gathering.svg?raw";
import polis from "#lib/assets/agora/project-detail/polis.svg?raw";

import type { shareImageParams } from "./share-image.js";

type Params = z.infer<typeof shareImageParams>;

const gradients = {
  sky: ["#f1eeff", "#bfd9ff"],
  mint: ["#f7ffee", "#c5f5ee"],
  lilac: ["#fdf2ff", "#ded1ff"],
  peach: ["#fff6eb", "#ffd4bd"],
  rose: ["#fff1f5", "#ffcfe2"],
  sunshine: ["#fffde5", "#ffe39e"],
};

const icons = {
  gathering: { svg: gathering, color: "#ffb323" },
  polis: { svg: polis, color: "#6b4eff" },
  prioritizing: {
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5 21v-6m7 6V9m7 12V3" stroke="white" stroke-width="2" stroke-linecap="round"/></svg>',
    color: "#23c16b",
  },
};

export async function renderShareImage({
  kind,
  gradient,
  source,
}: {
  kind: Params["kind"] | "article";
  gradient: Params["gradient"];
  source?: Uint8Array;
}) {
  const [start, end] = gradients[gradient];
  const background =
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <linearGradient id="bg" x2="80%" y2="100%"><stop offset="40%" stop-color="${start}"/><stop offset="100%" stop-color="${end}"/></linearGradient>
    <rect width="1200" height="630" fill="url(#bg)"/></svg>`);
  const layers: OverlayOptions[] = [];
  const activity =
    kind !== "article" && kind !== "organization" && kind !== "project";
  if (source) {
    const logo = kind === "organization";
    const artwork = sharp(source, {
      limitInputPixels: 24_000_000,
    }).autoOrient();
    const { format } = await artwork.metadata();
    if (format !== "jpeg" && format !== "png" && format !== "webp")
      throw new Error("Unsupported image format");
    const { data, info } = await artwork
      .resize({
        width: logo ? 500 : 1200,
        height: logo ? 420 : activity ? 440 : 630,
        fit: "inside",
      })
      .png()
      .toBuffer({ resolveWithObject: true });
    layers.push({
      input: data,
      left: Math.floor((1200 - info.width) / 2),
      top: Math.floor(((activity ? 510 : 630) - info.height) / 2),
    });
  }
  if (activity) {
    const { svg, color } = icons[kind];
    const center = source ? 510 : 315;
    const size = source ? 168 : 320;
    const badge = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="50%" cy="50%" r="47%" fill="${color}" stroke="white" stroke-width="8"/></svg>`,
    );
    const glyph = await sharp(Buffer.from(svg), { density: 1200 })
      .resize(size / 2)
      .png()
      .toBuffer();
    layers.push(
      { input: badge, left: 600 - size / 2, top: center - size / 2 },
      { input: glyph, left: 600 - size / 4, top: center - size / 4 },
    );
  }
  const image = sharp(background).composite(layers);
  const jpeg = await image.jpeg({ quality: 85 }).toBuffer();
  return jpeg.length < 600_000 ? jpeg : image.jpeg({ quality: 65 }).toBuffer();
}
