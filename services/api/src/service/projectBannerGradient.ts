import {
    projectBannerGradientValues,
    type ProjectBannerGradient,
} from "@/shared/types/project.js";

// Cycle through the palette in creation order. Listing, filtering, translating
// or renaming a project must never change its automatic banner.
export function resolveProjectBannerGradient({
    projectId,
    bannerGradient,
}: {
    projectId: number;
    bannerGradient?: ProjectBannerGradient | null;
}): ProjectBannerGradient {
    return (
        bannerGradient ??
        projectBannerGradientValues[
            projectId % projectBannerGradientValues.length
        ]
    );
}
