import type { mappingOpinionList } from "./analysis-list.js";

type Filters = Omit<Parameters<typeof mappingOpinionList>[0], "opinions">;

export function createAnalysisListReading() {
  const reading = $state<
    Filters & {
      search: string;
      includeLowerRanked: boolean;
      expanded?: { resetKey: string | undefined; limit: number };
    }
  >({
    search: "",
    sort: "most",
    votes: "all",
    origin: "all",
    includeLowerRanked: false,
  });
  return reading;
}
