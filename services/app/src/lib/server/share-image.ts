import { z } from "zod";

import * as m from "#lib/paraglide/messages.js";
import { jpegPreview } from "#lib/seo.js";

import { projectBannerGradientValues } from "../../../../shared/src/types/project.js";

export const shareImageParams = z.object({
  kind: z.enum([
    "organization",
    "project",
    "gathering",
    "polis",
    "prioritizing",
  ]),
  gradient: z.enum(projectBannerGradientValues),
  asset: z.string().regex(/^(?:none|[A-Za-z0-9_-]{22})$/),
});

type Params = z.infer<typeof shareImageParams>;

export function mediaUrl(asset: string) {
  const origin: unknown = import.meta.env.VITE_API_ORIGIN;
  if (typeof origin !== "string" || !origin) return;
  return new URL(`/api/v1/media/images/${asset}`, origin).href;
}

export function shareImage({
  kind,
  gradient,
  image,
}: {
  kind: Params["kind"];
  gradient?: Params["gradient"];
  image?: string;
}) {
  const label = {
    organization: m.org_logo,
    project: m.abuse_banner,
    gathering: m.project_detail_gathering,
    polis: m.project_detail_polis,
    prioritizing: m.project_detail_prioritization,
  }[kind];
  if (!image && (kind === "organization" || (kind === "project" && !gradient)))
    return;
  const asset = image?.split("/").at(-1) ?? "none";
  if (
    image &&
    (!shareImageParams.shape.asset.safeParse(asset).success ||
      asset === "none" ||
      mediaUrl(asset) !== image)
  ) {
    return {
      ogImage: image,
      ogImageAlt: kind === "organization" ? m.org_logo() : m.abuse_banner(),
    };
  }
  return jpegPreview({
    path: `/share/${kind}/${gradient ?? "sky"}/${asset}.jpg`,
    alt: label(),
  });
}
