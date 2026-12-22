<script module lang="ts">
  import type { IconName } from "./view-types.js";

  const tabControlClass = `
    min-h-11 cursor-pointer
    focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-base
  `;

  // Routed activity links and in-place Preview tabs share one visual treatment.
  export const conversationTabClass = `
    ${tabControlClass}
    inline-flex min-w-11 items-center justify-center
    gap-1.5 border-b-3 border-transparent px-2 text-sm font-medium wrap-anywhere
    text-conversation-action hover:text-primary-dark
    aria-selected:border-primary-base aria-selected:text-primary-base
    aria-[current=page]:border-primary-base aria-[current=page]:text-primary-base
    contrast-more:text-ink-dark
  `;

  const pillListClass = "flex max-w-full rounded-full bg-sky-lighter p-0.5";
  const pillClass = `
    ${tabControlClass}
    rounded-full py-1.5 text-ink-base
    aria-selected:bg-sky-white aria-selected:text-ink-dark
    aria-selected:shadow-(--shadow-surface-subtle)
    aria-[current=page]:bg-sky-white aria-[current=page]:text-ink-dark
    aria-[current=page]:shadow-(--shadow-surface-subtle)
  `;
  const adaptivePillClass = `
    ${pillClass}
    max-w-full min-w-0 flex-auto px-1.5 wrap-break-word
    sm:px-3
    xl:min-w-[clamp(5rem,10cqi,7.5rem)]
  `;
  export const adaptivePillListClass = `${pillListClass} flex-wrap`;
  export const adaptivePillLinkClass = `
    ${adaptivePillClass}
    inline-flex flex-wrap items-center justify-center gap-1 text-center text-base font-normal
  `;

  const tabClasses = {
    underline: {
      list: "flex max-w-full min-w-0 border-b border-sky-lighter px-3",
      trigger: `
        ${tabControlClass}
        border-b-2 border-transparent px-2.5 text-sm text-ink-light
        hover:text-ink-darker
        aria-selected:border-current aria-selected:text-ink-darker
      `,
    },
    pills: {
      list: pillListClass,
      trigger: `
        ${pillClass}
        min-w-[clamp(5rem,10cqi,7.5rem)] flex-1 px-3 wrap-anywhere
        @max-[58rem]:min-w-0
      `,
    },
    "adaptive-pills": {
      list: adaptivePillListClass,
      trigger: adaptivePillClass,
    },
    conversation: {
      list: "flex min-w-0 items-center gap-2",
      trigger: conversationTabClass,
    },
  };

  export interface Tab<Value extends string> {
    value: Value;
    label: string;
    icon?: IconName;
    count?: string | number;
    compactLabel?: boolean;
    status?: { label: string; active: boolean };
  }
</script>

<script lang="ts" generics="Value extends string">
  import { Tabs } from "bits-ui";
  import type { Snippet } from "svelte";

  import AnimatedAmount from "./animated-amount.svelte";
  import Icon from "./icon.svelte";

  let {
    value,
    onValueChange,
    tabs,
    label,
    rootProps = {},
    panel,
    layout,
    showAllPanels = false,
    keepMounted,
    appearance = "underline",
    tabsRef = $bindable(null),
  }: {
    tabs: readonly Tab<Value>[];
    value: NoInfer<Value>;
    onValueChange: (value: NoInfer<Value>) => void;
    label: NonNullable<Tabs.ListProps["aria-label"]>;
    rootProps?: Omit<
      Tabs.RootProps,
      "child" | "children" | "value" | "onValueChange" | "ref"
    >;
    /** Inactive panels are unmounted unless their value is in keepMounted. */
    panel: Snippet<[NoInfer<Value>]>;
    keepMounted?: readonly NoInfer<Value>[];
    /** Display panels together without tab semantics; keep the focused panel selected for a return to tabs. */
    showAllPanels?: boolean;
    appearance?: keyof typeof tabClasses;
    layout?: Snippet<[Snippet, Snippet]>;
    tabsRef?: HTMLElement | null;
  } = $props();

  const id = $props.id();

  function changeValue(next: string): void {
    // Bits UI provides a string; only forward a configured tab value.
    const tab = tabs.find((item) => item.value === next);
    if (tab) onValueChange(tab.value);
  }
</script>

{#snippet list()}
  {#if !showAllPanels}
    <Tabs.List
      bind:ref={tabsRef}
      class={tabClasses[appearance].list}
      aria-label={label}
    >
      {#each tabs as tab, index (tab.value)}
        {@const statusId = `${id}-status-${index}`}
        {@const countId =
          appearance === "conversation" && tab.count !== undefined
            ? `${id}-count-${index}`
            : undefined}
        <Tabs.Trigger
          class={[
            tabClasses[appearance].trigger,
            tab.icon
              ? `inline-flex items-center justify-center gap-1.5 wrap-anywhere`
              : appearance === "underline" && "inline-flex items-center gap-2",
            tab.icon &&
              appearance !== "conversation" &&
              `
                min-w-0
                aria-selected:font-semibold aria-selected:text-primary-dark
              `,
          ]}
          value={tab.value}
          aria-label={appearance === "conversation" ? tab.label : undefined}
          title={appearance === "conversation" ? tab.label : undefined}
          aria-describedby={[countId, tab.status?.active ? statusId : undefined]
            .filter(Boolean)
            .join(" ") || undefined}
        >
          {#if tab.icon}<Icon
              name={tab.icon}
              size={appearance === "conversation" ? 16 : 15}
            />{/if}
          {#if tab.count !== undefined && appearance !== "underline"}
            <span id={countId} class="tabular-nums"
              >{@render count(tab.count)}</span
            >
          {/if}
          {#if appearance === "conversation"}
            <span
              class={tab.icon && tab.compactLabel
                ? "@max-[29rem]/action-bar:sr-only"
                : undefined}>{tab.label}</span
            >
          {:else}{tab.label}{/if}
          {#if tab.count !== undefined && appearance === "underline"}
            <span class="rounded-sm bg-sky-lighter px-1 text-xs tabular-nums">
              {@render count(tab.count)}
            </span>
          {/if}
          {#if tab.status}
            <span
              class="
                size-1.5 flex-none rounded-full
                data-active:bg-green-darkest
              "
              data-tab-status
              data-active={tab.status.active ? "" : undefined}
              aria-hidden="true"
            ></span>
            {#if tab.status.active}
              <span id={statusId} hidden>{tab.status.label}</span>
            {/if}
          {/if}
        </Tabs.Trigger>
      {/each}
    </Tabs.List>
  {/if}
{/snippet}

{#snippet panels()}
  {#each tabs as tab (tab.value)}
    <Tabs.Content value={tab.value}>
      {#snippet child({ props })}
        <div
          {...showAllPanels
            ? {
                role: "group",
                "aria-label": tab.label,
                tabindex: -1,
                onfocusin: () => {
                  if (value !== tab.value) onValueChange(tab.value);
                },
              }
            : props}
        >
          {#if showAllPanels || value === tab.value || keepMounted?.includes(tab.value)}
            {@render panel(tab.value)}
          {/if}
        </div>
      {/snippet}
    </Tabs.Content>
  {/each}
{/snippet}
<Tabs.Root
  {...rootProps}
  bind:value={() => value, changeValue}
  data-shared-tabs
>
  {#if layout}{@render layout(list, panels)}{:else}
    {@render list()}
    {@render panels()}
  {/if}
</Tabs.Root>

{#snippet count(value: string | number)}
  {#if typeof value === "number"}<AnimatedAmount
      amount={value}
    />{:else}{value}{/if}
{/snippet}
