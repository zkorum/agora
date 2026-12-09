import hasOwn from "hasown";

/** A missing observation is not a count of zero, even for an otherwise populated group. */
export function readObservation<T>({
  series,
  id,
}: {
  series: Readonly<Partial<Record<string, T>>>;
  id: string;
}): T | undefined {
  return hasOwn(series, id) ? series[id] : undefined;
}
