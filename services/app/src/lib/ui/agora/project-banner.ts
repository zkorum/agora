import * as m from "#lib/paraglide/messages.js";

import { projectBannerGradientValues } from "../../../../../shared/src/types/project.js";

export type ProjectBannerGradient =
  (typeof projectBannerGradientValues)[number];

export const projectBannerGradientClasses = {
  sky: "gradient-banner-sky",
  mint: "gradient-banner-mint",
  lilac: "gradient-banner-lilac",
  peach: "gradient-banner-peach",
  rose: "gradient-banner-rose",
  sunshine: "gradient-banner-sunshine",
} satisfies Record<ProjectBannerGradient, string>;

const labels = {
  sky: m.project_banner_sky,
  mint: m.project_banner_mint,
  lilac: m.project_banner_lilac,
  peach: m.project_banner_peach,
  rose: m.project_banner_rose,
  sunshine: m.project_banner_sunshine,
} satisfies Record<ProjectBannerGradient, () => string>;

export function projectBannerGradients() {
  return projectBannerGradientValues.map((value) => ({
    value,
    label: labels[value](),
    class: projectBannerGradientClasses[value],
  }));
}
