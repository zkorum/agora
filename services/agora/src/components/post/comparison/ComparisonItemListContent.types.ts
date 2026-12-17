import type { RankingItemDisplayedContent } from "src/shared/types/zod";

export interface ComparisonItemListDisplayState {
  itemSlugId: string;
  sourceVersion: string;
  displayContent: RankingItemDisplayedContent | undefined;
}
