import type { mappingOpinionList } from "./analysis-list.js";

type Filters = Omit<Parameters<typeof mappingOpinionList>[0], "opinions">;

export function createAnalysisListReading() {
  const reading = $state<
    Filters & {
      search: string;
      expanded?: { resetKey: string | undefined; limit: number };
      browsing?: {
        resetKey: string | undefined;
        limit: number;
        revealed: boolean;
      };
    }
  >({
    search: "",
    sort: "most",
    votes: "all",
    origin: "all",
  });
  return reading;
}
