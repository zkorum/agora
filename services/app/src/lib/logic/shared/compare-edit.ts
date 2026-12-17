export type EditChoice = "current" | "mine";

export interface EditValues<Value> {
  readonly original: Value;
  readonly current: Value;
  readonly mine: Value;
}

/** Compare one independently editable value, or a whole dependent group. */
export function compareEdit<Value>({
  original,
  current,
  mine,
  equals = ({ left, right }) => Object.is(left, right),
}: EditValues<Value> & {
  equals?: (pair: { left: Value; right: Value }) => boolean;
}): EditChoice | "conflict" {
  if (
    equals({ left: mine, right: original }) ||
    equals({ left: mine, right: current })
  )
    return "current";
  return equals({ left: current, right: original }) ? "mine" : "conflict";
}
