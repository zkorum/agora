<script lang="ts">
  import { formatExactAmount } from "$logic/shared/format-amount.js";

  let {
    managingOrganizationNames,
    description,
  }: {
    managingOrganizationNames: readonly string[];
    description?: string;
  } = $props();

  const first = $derived(managingOrganizationNames.at(0));
  const additional = $derived(managingOrganizationNames.length - 1);
</script>

{#if first ?? description}
  <span
    class="
      flex max-w-full min-w-0 items-center gap-1 text-xs/4 font-normal
      text-ink-light
      group-focus-visible/project:block
      group-focus-visible/project:wrap-anywhere
    "
    title={[description, ...managingOrganizationNames]
      .filter(Boolean)
      .join("\n")}
  >
    {#if description}
      <span
        class={[
          `
            truncate
            group-focus-visible/project:whitespace-normal
          `,
          first && "max-w-1/2 shrink-0",
        ]}>{description}</span
      >
      {#if first}<span>·</span>{/if}
    {/if}
    {#if first}
      <bdi
        class="
          min-w-0 truncate
          group-focus-visible/project:whitespace-normal
        ">{first}</bdi
      >
      {#if additional > 0}
        <bdi
          dir="ltr"
          class="
            shrink-0 whitespace-nowrap
            group-focus-visible/project:hidden
          "
          aria-hidden="true">+{formatExactAmount(additional)}</bdi
        >
        <span
          class="
            sr-only
            group-focus-visible/project:not-sr-only
          "
        >
          {#each managingOrganizationNames.slice(1) as name, index (`${index}:${name}`)}
            · <bdi>{name}</bdi>
          {/each}
        </span>
      {/if}
    {/if}
  </span>
{/if}
