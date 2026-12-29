type Choice<Value extends string> = Readonly<{ value: Value; label: string }>;

export function collectionFilter<const Value extends string>({
  label,
  items,
  value,
  disabled = false,
  onchange,
}: {
  label: string;
  items: readonly [Choice<Value>, ...Choice<Value>[]];
  value: NoInfer<Value>;
  disabled?: boolean;
  onchange: (next: NoInfer<Value>) => void;
}) {
  const [neutral] = items;
  const activeLabel =
    value === neutral.value
      ? undefined
      : items.find((item) => item.value === value)?.label;
  return {
    label,
    items,
    value,
    disabled,
    activeLabel,
    onchange: (next: string) => {
      if (disabled || next === value) return;
      const choice = items.find((item) => item.value === next);
      if (choice) onchange(choice.value);
    },
    reset: () => {
      if (!disabled && value !== neutral.value) onchange(neutral.value);
    },
  };
}

export type CollectionFilter = ReturnType<typeof collectionFilter>;
