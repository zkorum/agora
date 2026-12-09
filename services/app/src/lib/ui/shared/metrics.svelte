<script lang="ts">
  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";

  import Icon from "./icon.svelte";
  import type { IconName, Metric } from "./view-types.js";

  type Props =
    | {
        variant: "inline";
        items: readonly {
          icon: IconName;
          label: string;
          value: string;
          datetime?: string;
        }[];
      }
    | { variant?: "summary"; items: readonly Metric<number | undefined>[] }
    | {
        variant: "detail";
        primary: Metric;
        items: readonly Metric[];
      };
  let props: Props = $props();
</script>

{#if props.variant === "inline"}
  <ul
    class="
      flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium
      text-conversation-action tabular-nums
    "
  >
    {#each props.items as item (item)}
      <li
        class="
          inline-flex max-w-full shrink-0 items-center gap-1 wrap-anywhere
        "
        title={item.label}
      >
        <Icon name={item.icon} size={16} />
        <span class="sr-only">{item.label}</span>
        {#if item.datetime}<time aria-hidden="true" datetime={item.datetime}
            >{item.value}</time
          >{:else}<bdi aria-hidden="true">{item.value}</bdi>{/if}
      </li>
    {/each}
  </ul>
{:else if props.variant === "detail"}
  <dl class="m-0 grid min-w-0 gap-2 text-start">
    <div class="grid min-w-0 gap-1">
      <dt class="text-sm font-medium wrap-anywhere text-ink-dark"
        >{props.primary.label}</dt
      >
      <dd
        class="
          m-0 text-title-md font-semibold wrap-anywhere text-ink-dark
          tabular-nums
        "
      >
        <bdi>{formatExactAmount(props.primary.value)}</bdi>
      </dd>
    </div>
    {#each props.items as item (item.label)}
      <div class="grid min-w-0 border-t border-sky-lighter pt-2 wrap-anywhere">
        <dt class="text-sm text-ink-base">{item.label}</dt>
        <dd class="m-0 font-medium text-ink-dark tabular-nums">
          <bdi>{formatExactAmount(item.value)}</bdi>
        </dd>
      </div>
    {/each}
  </dl>
{:else}
  <dl
    class="
      m-0 grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))]
      gap-3
    "
  >
    {#each props.items as item (item.label)}
      <div
        class="
          flex min-w-0 flex-col justify-between gap-2 rounded-xl border
          border-sky-lighter bg-sky-white p-4
        "
      >
        <dt class="min-w-0 text-sm wrap-anywhere text-ink-base">{item.label}</dt
        >
        <dd
          class="
            m-0 min-w-0 text-title-sm font-semibold wrap-anywhere text-ink-dark
            tabular-nums
          "
        >
          <bdi>{item.value === undefined ? "—" : formatAmount(item.value)}</bdi>
        </dd>
      </div>
    {/each}
  </dl>
{/if}
