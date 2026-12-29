<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import ConversationGuidanceBadge from "$ui/shared/conversation-guidance-badge.svelte";

  import type { FaqComparison } from "./faq-content.js";

  let {
    table,
    caption,
    targetBasePath = "",
    onTarget,
  }: {
    table: FaqComparison;
    caption: string;
    targetBasePath?: string;
    onTarget?: (hash: string) => void;
  } = $props();
  const targetArrow = $derived(
    targetBasePath
      ? "icon-[lucide--arrow-up-right] rtl:-scale-x-100"
      : "icon-[lucide--arrow-down]",
  );
  const symbols = $derived([
    {
      mark: "✓",
      icon: "icon-[lucide--check] text-green-darkest",
      label: m.landing_methods_yes(),
    },
    {
      mark: "✕",
      icon: "icon-[lucide--x] text-muted-foreground",
      label: m.landing_methods_no(),
    },
    {
      mark: "🔒",
      icon: "icon-[lucide--lock-keyhole] text-muted-foreground",
      label: table.paidPlan,
    },
    {
      mark: "⚠",
      icon: "icon-[lucide--triangle-alert] text-amber-700",
      label: table.limitation,
    },
    { mark: "–", icon: undefined, label: table.notApplicable },
  ]);

  function symbolFor(value: string) {
    return symbols.find(
      ({ mark }) =>
        value === mark ||
        (mark !== "✕" && mark !== "–" && value.startsWith(`${mark} `)),
    );
  }

  const legend = $derived.by(() => {
    const used = new Set(
      table.rows.flatMap((row) => row.values.map(symbolFor)),
    );
    return symbols.filter((symbol) => used.has(symbol));
  });

  function isCompactValue(value: string) {
    return (
      value === "✓" || value === "✕" || value === "–" || /^\d+$/.test(value)
    );
  }
</script>

{#snippet result(value: string)}
  {@const symbol = symbolFor(value)}
  {#if symbol?.icon}
    {@const text = value.slice(symbol.mark.length + 1)}
    <span class="inline-flex items-start gap-1.5 align-middle">
      <span
        aria-hidden="true"
        class={[
          symbol.icon,
          "shrink-0",
          symbol.mark === "🔒" ? "mt-0.5 size-4" : "size-5",
        ]}
      ></span>
      {#if !text}
        <span class="sr-only">{symbol.label}</span>
      {:else if symbol.mark === "✓"}
        <span>{text}</span>
      {:else}
        <span><span class="sr-only">{symbol.label} </span>{text}</span>
      {/if}
    </span>
  {:else if symbol}
    <span aria-hidden="true" class="text-lg text-muted-foreground"
      >{symbol.mark}</span
    >
    <span class="sr-only">{symbol.label}</span>
  {:else}
    {value}
  {/if}
{/snippet}

<div
  class="
    @container overflow-hidden rounded-2xl border border-border bg-background
  "
>
  <table
    class="
      w-full table-fixed text-start text-sm wrap-anywhere
      @max-[12rem]:[&_:is(th,td)]:px-0.5
    "
  >
    <caption class="sr-only">{caption}</caption>
    <thead>
      <tr>
        <th
          scope="col"
          class={[
            `
              w-[56%] px-2 py-4 text-start font-semibold
              sm:px-5
            `,
            table.rows.some((row) => row.kind) ? "sm:w-[48%]" : "sm:w-[36%]",
          ]}
        >
          {table.firstColumnLabel}
        </th>
        {#each table.columns as column, i (column)}
          <th
            scope="col"
            class={[
              `
                px-1 py-3 font-bold
                sm:text-base
              `,
              i === 0 && "bg-gradient-light-purple text-primary-dark",
            ]}
          >
            <span
              class="
                flex flex-col items-center justify-center gap-1
                sm:flex-row sm:gap-2
              "
            >
              <img
                src={i === 0
                  ? "/images/agora-logo-icon.svg"
                  : "/images/polis-mark.svg"}
                alt=""
                class="size-6 object-contain"
              />
              <bdi>{column}</bdi>
            </span>
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each table.rows as row (row.feature)}
        {@const compact = row.values.every(isCompactValue)}
        {@const linkStyle =
          row.target && "relative hover:bg-gradient-light-purple/40"}
        {#snippet featureText()}
          {row.feature}
          {#if row.target}
            <span
              aria-hidden="true"
              class={[
                targetArrow,
                `
                  ms-1 size-3.5 align-middle text-brand-purple
                  sm:hidden
                `,
              ]}
            ></span>
          {/if}
        {/snippet}
        {#snippet feature()}
          {#if row.kind !== undefined || (row.icon && row.label)}
            {#if row.kind}
              <ConversationGuidanceBadge kind={row.kind} />
            {:else}
              <span class="flex items-center gap-1.5 font-semibold">
                <span
                  aria-hidden="true"
                  class="
                    inline-flex size-6.5 shrink-0 items-center justify-center
                    rounded-md bg-gradient-light-purple text-brand-purple
                  "
                >
                  <span class={[row.icon, "size-4"]}></span>
                </span>
                {row.label}
              </span>
            {/if}
            <span
              class="
                mt-1 block text-xs font-normal text-secondary-foreground
                sm:text-sm
              "
            >
              {@render featureText()}
            </span>
          {:else}
            {@render featureText()}
          {/if}
        {/snippet}
        {#snippet rowHeading()}
          {#if row.target}
            <a
              href={`${targetBasePath}#${row.target}`}
              onclick={(event) => {
                if (
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.shiftKey &&
                  !event.altKey
                ) {
                  onTarget?.(event.currentTarget.hash);
                }
              }}
              class="
                flex items-center gap-1.5
                after:absolute after:inset-0 after:z-10
                focus-visible:outline-none
                focus-visible:after:outline-2
                focus-visible:after:-outline-offset-2
                focus-visible:after:outline-primary-base
              "
            >
              <span class="min-w-0 flex-1">{@render feature()}</span>
              <span
                aria-hidden="true"
                class={[
                  targetArrow,
                  `
                    size-4 shrink-0 text-brand-purple
                    max-sm:hidden
                  `,
                ]}
              ></span>
            </a>
          {:else}
            {@render feature()}
          {/if}
        {/snippet}
        {#if row.groupHeading}
          <tr class="border-t border-border">
            <th
              colspan="3"
              class="
                bg-gradient-light-purple/55 p-2 text-start text-sm font-semibold
                text-primary-dark
                sm:px-5
              "
            >
              {row.groupHeading}
            </th>
          </tr>
        {/if}
        <tr
          class={[
            "border-t border-border",
            !compact && "max-sm:hidden",
            linkStyle,
          ]}
        >
          <th
            scope="row"
            class="
              px-2 py-3 text-start font-medium
              sm:px-5
            "
          >
            {@render rowHeading()}
          </th>
          {#each row.values as value, i (table.columns[i])}
            <td
              class={[
                `
                  px-2 py-3 text-secondary-foreground
                  sm:px-5
                `,
                isCompactValue(value) && "text-center",
                i === 0 && "bg-gradient-light-purple/55",
              ]}
            >
              {@render result(value)}
            </td>
          {/each}
        </tr>
        {#if !compact}
          <tr class={["border-t border-border", "sm:hidden", linkStyle]}>
            <td colspan="3">
              <div class="px-2 py-3 font-semibold">{@render rowHeading()}</div>
              <dl>
                {#each row.values as value, i (table.columns[i])}
                  <div
                    class={[
                      "grid grid-cols-[auto_1fr] gap-3 px-2 py-2.5",
                      i === 0 && "bg-gradient-light-purple/55",
                    ]}
                  >
                    <dt class="min-w-12 font-medium"
                      ><bdi>{table.columns[i]}</bdi></dt
                    >
                    <dd
                      class={[
                        "text-secondary-foreground",
                        isCompactValue(value) && "text-center",
                      ]}
                    >
                      {@render result(value)}
                    </dd>
                  </div>
                {/each}
              </dl>
            </td>
          </tr>
        {/if}
      {/each}
    </tbody>
  </table>
</div>
{#if legend.length > 0}
  <p class="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
    {#each legend as symbol (symbol.mark)}
      <span class="inline-flex items-center gap-1.5">
        {#if symbol.icon}
          <span aria-hidden="true" class={[symbol.icon, "size-4 shrink-0"]}
          ></span>
        {:else}
          <span aria-hidden="true">{symbol.mark}</span>
        {/if}
        {symbol.label}
      </span>
    {/each}
  </p>
{/if}
