<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    label,
    columns,
    cellAlignment = "middle",
    stackWhenNarrow = false,
    children,
  }: {
    label: string;
    columns: readonly { label: string; width?: string }[];
    cellAlignment?: "middle" | "baseline";
    stackWhenNarrow?: boolean;
    children: Snippet<[Snippet<[string]>]>;
  } = $props();
</script>

{#snippet narrowLabel(label: string)}
  {#if stackWhenNarrow}<span
      aria-hidden="true"
      class="
        me-1 hidden text-xs font-medium text-ink-light
        @max-3xl/collection:inline
      ">{label}:</span
    >{/if}
{/snippet}

<div
  class={[
    `
      @container/collection min-w-0 rounded-xl border border-sky-lighter
      bg-sky-white
    `,
    !stackWhenNarrow && "overflow-x-auto",
  ]}
>
  <table
    class={[
      `
        w-full border-collapse text-start text-sm wrap-anywhere text-ink-base
        [&_td]:px-4 [&_td]:py-3
      `,
      cellAlignment === "baseline"
        ? "[&_td]:align-baseline"
        : "[&_td]:align-middle",
      stackWhenNarrow &&
        `
          table-fixed
          @max-3xl/collection:[&_tbody_tr]:grid
          @max-3xl/collection:[&_tbody_tr]:grid-cols-1
          @max-3xl/collection:[&_tbody_tr]:gap-2
          @max-3xl/collection:[&_tbody_tr]:p-4
          @max-3xl/collection:[&_td]:p-0
        `,
    ]}
  >
    <caption class="sr-only">{label}</caption>
    <thead
      class={[
        "bg-sky-lightest",
        stackWhenNarrow && "@max-3xl/collection:sr-only",
      ]}
    >
      <tr
        >{#each columns as column (column.label)}<th
            scope="col"
            class={["px-4 py-3 text-start font-semibold", column.width]}
            >{column.label}</th
          >{/each}</tr
      >
    </thead>
    <tbody
      class="
        divide-y divide-sky-lighter
        [&_tr]:relative [&_tr]:isolate
        [&_tr:has([data-collection-primary-link]:hover)]:hover:bg-sky-lightest
      ">{@render children(narrowLabel)}</tbody
    >
  </table>
</div>
