/** Match the Projects and History collections, including unfilled tracks in the last row. */
export const collectionGrid =
  "grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-4";

export const historyActivityGrid = "grid gap-4 @min-[54rem]:grid-cols-2";

export function projectCardSize(compact: boolean) {
  return compact
    ? { card: "min-h-80", cover: "h-24" }
    : { card: "min-h-(--project-card-min-height,417px)", cover: "h-32" };
}
