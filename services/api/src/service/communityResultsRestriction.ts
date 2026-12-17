import type { communityResultsVisibilityValues } from "@/shared-backend/schema.js";

export type CommunityResultsVisibility =
    (typeof communityResultsVisibilityValues)[number];

export function getCommunityResultsRestriction({
    visibility,
    isClosed,
}: {
    visibility: CommunityResultsVisibility | null;
    isClosed: boolean;
}): Exclude<CommunityResultsVisibility, "everyone"> | undefined {
    if (visibility === "facilitators_only") return visibility;
    if (visibility === "while_closed" && !isClosed) return visibility;
    return undefined;
}
