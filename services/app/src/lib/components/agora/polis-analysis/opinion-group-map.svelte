<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { PolisOpinionGroup } from "$logic/agora/polis-analysis.js";
  import {
    formatExactAmount,
    formatPercent,
  } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  let {
    groups,
    total,
    selected,
    myGroupId,
    allowAll = false,
    label,
    onselect,
  }: {
    groups: readonly Pick<
      PolisOpinionGroup,
      "id" | "name" | "participantCount"
    >[];
    total: number;
    selected?: string;
    myGroupId?: string;
    allowAll?: boolean;
    label?: string;
    onselect?: (id: string | undefined) => void;
  } = $props();

  // These shapes are schematic. Neither position nor area encodes vote distance or group size.
  const art = import.meta.glob<string>(
    "../../../assets/agora/opinion-groups/*.svg",
    {
      eager: true,
      import: "default",
      query: "?url",
    },
  );
  // Keep each shape inside its own button so tapping an edge selects the right group.
  const pair = ["col-span-5 col-start-2", "col-span-5"];
  const third = "col-span-6 @min-[16rem]/map:col-span-4";
  const layouts: Readonly<Partial<Record<number, readonly string[]>>> = {
    2: ["col-span-6", "col-span-6 pt-[6cqw] [&>img]:w-9/10"],
    3: [
      "col-span-8 col-start-3 [&>img]:w-2/3",
      "col-span-6 col-start-1",
      "col-span-6 pt-[4cqw]",
    ],
    4: [...pair, ...pair],
    5: [...pair, third, third, `${third} @max-[16rem]/map:col-start-4`],
    6: [
      ...pair,
      third,
      third,
      third,
      "col-span-6 @min-[16rem]/map:col-start-4",
    ],
  };
  const layout = $derived(layouts[groups.length]);
</script>

{#if groups.length}
  <div
    role="group"
    aria-label={label ?? m.polis_analysis_map()}
    class="@container/map isolate mx-auto w-full max-w-104 self-start"
  >
    <div
      class={[
        "mx-auto grid items-center gap-1",
        layout
          ? "grid-cols-12"
          : `
            grid-cols-1
            @min-[14rem]/map:grid-cols-2
          `,
        layout && groups.length <= 3 && "w-11/12",
      ]}
    >
      {#each groups as group, i (group.id)}
        {@const current = selected === group.id}
        {@const active = selected === undefined || current}
        {@const count = formatExactAmount(group.participantCount)}
        {@const percent = formatPercent(
          total ? group.participantCount / total : 0,
        )}
        {@const mine = group.id === myGroupId}
        {@const groupLabel = m.polis_analysis_group_accessible({
          group: group.name,
          count,
          percent,
        })}
        {@const name = mine
          ? m.polis_analysis_my_group_accessible({ label: groupLabel })
          : groupLabel}
        {@const gridClass = [
          "@container grid min-w-0 grid-cols-1 place-items-center",
          layout?.[i],
          layout && "@max-[12rem]/map:col-span-full @max-[12rem]/map:pt-0",
        ]}
        {#snippet badge()}
          {#if layout}
            <img
              src={art[
                `../../../assets/agora/opinion-groups/cluster${groups.length}-${i + 1}-${active ? "on" : "off"}-v2.svg`
              ]}
              alt=""
              draggable="false"
              class="
                pointer-events-none col-start-1 row-start-1 block h-auto w-full
                @max-[12rem]/map:hidden
                rtl:-scale-x-100
              "
            />
          {/if}
          <span
            class={[
              `
                pointer-events-none z-10 col-start-1 row-start-1 flex w-max
                max-w-full flex-col items-center gap-0.5 rounded-lg border p-1
                text-center text-sm/tight text-ink-dark
                @max-[12rem]/map:w-full
              `,
              active
                ? "border-primary-base bg-primary-lightest shadow-md"
                : "border-sky-lighter bg-sky-white/95 shadow-sm",
            ]}
          >
            <strong
              class={[
                `
                  max-w-full text-[clamp(.75rem,11cqw,.875rem)] font-semibold
                  text-balance hyphens-auto
                `,
                onselect && "line-clamp-3",
                /\s/.test(group.name) ? "wrap-anywhere" : "break-all",
              ]}>{group.name}</strong
            >
            <span class="max-w-full text-xs wrap-anywhere text-ink-base"
              ><span
                class="icon-[lucide--users] align-[-.125em]"
                aria-hidden="true"
              ></span>
              {count} ({percent})</span
            >
            {#if mine}<span
                class="
                  flex items-center gap-1 text-xs font-semibold
                  text-primary-dark
                "
                ><span class="icon-[lucide--user-round]" aria-hidden="true"
                ></span>{m.polis_analysis_me()}</span
              >{/if}
          </span>
        {/snippet}
        {#if onselect}
          <Button
            variant="unstyled"
            class={[
              gridClass,
              `
                cursor-pointer touch-manipulation rounded-lg select-none
                hover:brightness-105
                focus-visible:z-30 focus-visible:outline-3
                focus-visible:outline-offset-4
                focus-visible:outline-primary-base
              `,
            ]}
            aria-label={name}
            title={name}
            aria-pressed={current}
            onclick={() => {
              onselect(allowAll && current ? undefined : group.id);
            }}>{@render badge()}</Button
          >
        {:else}
          <div class={gridClass}>{@render badge()}</div>
        {/if}
      {/each}
    </div>
  </div>
{/if}
