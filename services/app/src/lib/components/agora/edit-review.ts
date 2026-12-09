import { replaceEqualDeep } from "@tanstack/svelte-query";

export interface ChangeSummaryRow {
  label: string;
  detail?: string;
}

export interface Edit<T> {
  previous: T;
  next: T;
}

/** Every field of the save model, including optional fields, needs a presenter.
 * The comparison supplies the values; callers only describe how to display them. */
type FieldReviews<T> = {
  [K in keyof T]-?: (edit: Edit<T[K]>) => ChangeSummaryRow[];
};

export function reviewFields<T extends object>({
  previous,
  next,
  fields,
}: Edit<T> & { fields: FieldReviews<T> }): ChangeSummaryRow[] {
  const rows: ChangeSummaryRow[] = [];
  for (const key in fields) {
    const edit = { previous: previous[key], next: next[key] };
    if (replaceEqualDeep(edit.previous, edit.next) === edit.previous) continue;
    const present = fields[key];
    rows.push(...present(edit));
  }
  return rows;
}

export function valueRow<T>({
  label,
  display,
}: {
  label: () => string;
  display: (value: T) => string | undefined;
}) {
  return ({ next }: Edit<T>): ChangeSummaryRow[] => [
    { label: label(), detail: display(next) },
  ];
}
