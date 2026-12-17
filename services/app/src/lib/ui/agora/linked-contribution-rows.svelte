<script lang="ts" generics="Row extends { id: string }">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    rows,
    keepVisible,
    children,
    class: listClass,
    rowClass,
    horizontalWhenWide = false,
    labelledby,
    describedby,
  }: {
    rows: readonly Row[];
    keepVisible?: (row: Row) => boolean;
    children: Snippet<[Row, number]>;
    class?: string;
    rowClass?: string;
    horizontalWhenWide?: boolean;
    labelledby?: string;
    describedby?: string;
  } = $props();
  const uid = $props.id();
  const pageSize = 24;
  let limit = $state(pageSize);
  const visible = $derived(
    rows.length <= limit
      ? rows
      : keepVisible
        ? rows.filter((row, index) => index < limit || keepVisible(row))
        : rows.slice(0, limit),
  );
  const hasMore = $derived(rows.length > visible.length);
  async function showMore() {
    // Pinned additions may already be visible beyond the current page.
    // Start the next page (and keyboard focus) at an actually hidden row.
    let firstNewIndex = limit;
    while (firstNewIndex < rows.length && keepVisible?.(rows[firstNewIndex]))
      firstNewIndex++;
    if (firstNewIndex >= rows.length) return;
    const firstNew = rows[firstNewIndex];
    limit = firstNewIndex + pageSize;
    await tick();
    document.getElementById(`${uid}-${firstNew.id}`)?.focus();
  }
</script>

<ul
  id={uid}
  class={["@container/contributions", listClass]}
  aria-labelledby={labelledby}
  aria-describedby={describedby}
>
  {#each visible as row, index (row.id)}
    <li
      id={`${uid}-${row.id}`}
      tabindex="-1"
      class={[
        rowClass,
        "grid min-w-0 grid-cols-1",
        horizontalWhenWide &&
          `
            @sm/contributions:flex @sm/contributions:items-center
            @sm/contributions:gap-2
          `,
      ]}
    >
      {@render children(row, index)}
    </li>
  {/each}
</ul>
{#if hasMore}
  <Button
    size="control"
    variant="quiet"
    class="justify-self-start"
    aria-controls={uid}
    onclick={showMore}>{m.common_see_more()}</Button
  >
{/if}
