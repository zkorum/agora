import type { ComponentProps } from "svelte";
import { describe, expect, expectTypeOf, test } from "vitest";

import type Combobox from "./combobox.svelte";
import type Select from "./select.svelte";
import {
  createSelectionSearch,
  findSelectionItem,
  getSelectionItems,
  resolveMultipleSelectionChange,
  resolveSingleSelectionChange,
} from "./selection.js";
import type { SelectItem } from "./view-types.js";

type Value = "fr" | "ja" | "es";
type Item = SelectItem<Value> & { category: string };
const items: readonly Item[] = [
  {
    value: "fr",
    label: "Français",
    searchText: "French fr",
    category: "language",
  },
  {
    value: "ja",
    label: "日本語",
    searchText: "Japanese ja",
    category: "language",
  },
  {
    value: "es",
    label: "Español",
    description: "Spanish language",
    disabled: true,
    category: "language",
  },
];

describe("selection contracts", () => {
  test("component props retain the correlated value mode and literal identifiers", () => {
    type SelectComponentProps = ComponentProps<typeof Select<Item>>;
    type ComboboxComponentProps = ComponentProps<typeof Combobox<Item>>;
    type SingleProps = Extract<SelectComponentProps, { type: "single" }>;
    type MultipleProps = Extract<ComboboxComponentProps, { type: "multiple" }>;
    expectTypeOf<SingleProps["value"]>().toEqualTypeOf<Value | undefined>();
    expectTypeOf<MultipleProps["value"]>().toEqualTypeOf<Value[]>();
    expectTypeOf<NonNullable<SingleProps["onValueChange"]>>().toEqualTypeOf<
      (value: Value | undefined) => void
    >();
    expectTypeOf<
      Extract<
        keyof NonNullable<SelectComponentProps["triggerProps"]>,
        "disabled" | "dir" | "name" | "form"
      >
    >().toEqualTypeOf<never>();
    expectTypeOf<
      Extract<
        keyof NonNullable<ComboboxComponentProps["inputProps"]>,
        | "disabled"
        | "dir"
        | "placeholder"
        | "name"
        | "required"
        | "form"
        | "clearOnDeselect"
      >
    >().toEqualTypeOf<never>();
  });

  test("typed lookups preserve caller metadata and explicitly represent absence", () => {
    const selected = findSelectionItem({ items, value: "fr" });
    expectTypeOf(selected).toEqualTypeOf<Item | undefined>();
    expect(selected?.category).toBe("language");
    expect(findSelectionItem({ items, value: "" })).toBeUndefined();
    expect(findSelectionItem({ items, value: undefined })).toBeUndefined();
    expect(findSelectionItem({ items, value: "unknown" })).toBeUndefined();
  });

  test("multiple changes retain order, deduplicate and preserve existing disabled values", () => {
    const change = resolveMultipleSelectionChange({
      items,
      previous: ["es", "fr"],
      values: ["ja", "fr", "ja", "es"],
    });
    expect(change).toEqual({ accepted: true, value: ["ja", "fr", "es"] });
    expect(items.map((item) => item.value)).toEqual(["fr", "ja", "es"]);
  });

  test("single changes cannot choose disabled or unknown items or clear disabled ones", () => {
    for (const change of [
      { previous: "fr", value: "es" },
      { previous: "fr", value: "unknown" },
      { previous: "es", value: "" },
    ]) {
      expect(resolveSingleSelectionChange({ items, ...change })).toEqual({
        accepted: false,
      });
    }
    expect(
      resolveSingleSelectionChange({ items, previous: "es", value: "fr" }),
    ).toEqual({ accepted: true, value: "fr" });
    expect(
      resolveSingleSelectionChange({ items, previous: "fr", value: "" }),
    ).toEqual({ accepted: true, value: undefined });
  });

  test("multiple changes reject unknown items and protect disabled values", () => {
    for (const change of [
      { previous: ["fr"], values: ["fr", "es"] },
      { previous: ["es", "fr"], values: ["fr"] },
      { previous: ["fr"], values: ["ja", "unknown"] },
    ]) {
      expect(resolveMultipleSelectionChange({ items, ...change })).toEqual({
        accepted: false,
      });
    }
    expect(
      resolveMultipleSelectionChange({ items, previous: ["fr"], values: [] }),
    ).toEqual({ accepted: true, value: [] });
  });

  test("selected item presentation uses canonical order and caller metadata", () => {
    const selected = getSelectionItems({ items, values: ["ja", "fr"] });
    expectTypeOf(selected).toEqualTypeOf<Item[]>();
    expect(selected).toEqual([items[0], items[1]]);
  });

  test("option indexing treats object-property-like IDs as ordinary data", () => {
    const options = [
      { value: "__proto__", label: "First" },
      { value: "constructor", label: "Second" },
    ];
    expect(
      resolveMultipleSelectionChange({
        items: options,
        previous: [],
        values: ["__proto__", "constructor"],
      }),
    ).toEqual({ accepted: true, value: ["__proto__", "constructor"] });
  });

  test("large multiple changes do not repeatedly scan all options", () => {
    function readsFor(size: number): number {
      let reads = 0;
      const options: SelectItem[] = [];
      const values: string[] = [];
      for (let index = 0; index < size; index++) {
        const value = String(index);
        options.push({
          get value() {
            reads++;
            return value;
          },
          label: value,
        });
        values.push(value);
      }
      const result = resolveMultipleSelectionChange({
        items: options,
        previous: [],
        values,
      });
      expect(result.accepted).toBe(true);
      return reads;
    }
    expect(readsFor(128)).toBeLessThanOrEqual(readsFor(64) * 3);
  });
});

describe("selection search", () => {
  const search = createSelectionSearch(items);

  test("normalizes whitespace, case and accents without changing visible labels", () => {
    expect(search("  FRANCAIS  ")).toEqual([items[0]]);
    expect(items[0]?.label).toBe("Français");
  });

  test("searches aliases, descriptions and native-script labels", () => {
    expect(search("french fr")).toEqual([items[0]]);
    expect(search("Japanese")).toEqual([items[1]]);
    expect(search("日本語")).toEqual([items[1]]);
    expect(search("spanish language")).toEqual([items[2]]);
  });

  test("empty search keeps canonical options and no match returns an empty result", () => {
    expect(search("   ")).toBe(items);
    expect(search("unavailable-language")).toEqual([]);
    expect(createSelectionSearch([])("French")).toEqual([]);
  });
});
