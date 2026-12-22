<script lang="ts">
  import AnimatedAmount from "./animated-amount.svelte";
  import Icon from "./icon.svelte";
  import type { IconName, Metric } from "./view-types.js";

  type InlineMetric = { icon: IconName; label: string } & (
    | { value: number; exact?: boolean; datetime?: never }
    | { value: string; datetime: string }
  );

  type Props =
    | {
        variant: "inline";
        scope?: string;
        items: readonly InlineMetric[];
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
    {#each props.items as item (item.icon)}
      <li
        class="
          inline-flex max-w-full shrink-0 items-center gap-1 wrap-anywhere
        "
        title={item.label}
      >
        <Icon name={item.icon} size={16} />
        <span class="sr-only">{item.label}</span>
        {#if item.datetime !== undefined}
          <time aria-hidden="true" datetime={item.datetime}>{item.value}</time>
        {:else}
          <span aria-hidden="true">
            <AnimatedAmount
              amount={item.value}
              exact={item.exact}
              scope={props.scope}
            />
          </span>
        {/if}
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
        <AnimatedAmount amount={props.primary.value} exact />
      </dd>
    </div>
    {#each props.items as item (item.label)}
      <div class="grid min-w-0 border-t border-sky-lighter pt-2 wrap-anywhere">
        <dt class="text-sm text-ink-base">{item.label}</dt>
        <dd class="m-0 font-medium text-ink-dark tabular-nums">
          <AnimatedAmount amount={item.value} exact />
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
          {#if item.value === undefined}
            <bdi>—</bdi>
          {:else}
            <AnimatedAmount amount={item.value} />
          {/if}
        </dd>
      </div>
    {/each}
  </dl>
{/if}
