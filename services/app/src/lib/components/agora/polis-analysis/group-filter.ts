import type { PolisOpinionGroup } from "$logic/agora/polis-analysis.js";

/** Keep the aggregate option separate even if a group happens to be named "all". */
export function groupFilter({
  groups,
  selected,
  all,
}: {
  groups: readonly PolisOpinionGroup[];
  selected: string | undefined;
  all: string;
}) {
  const options = [
    { value: "all", label: all, id: undefined },
    ...groups.map((group) => ({
      value: `group:${group.id}`,
      label: group.name,
      id: group.id,
    })),
  ];
  return {
    options,
    value: options.find((option) => option.id === selected)?.value ?? "all",
    idFor: (value: string | undefined) =>
      options.find((option) => option.value === value)?.id,
  };
}
