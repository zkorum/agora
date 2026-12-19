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
  // Keep the schematic silhouettes, but let each row grow with its badges.
  const fiveGroupLayout = [
    "col-span-5 col-start-2",
    "col-span-5",
    "col-span-4 col-start-1",
    "col-span-4",
    "col-span-4",
  ];
  const layouts: Readonly<Partial<Record<number, readonly string[]>>> = {
    2: ["col-span-6", "col-span-6"],
    3: ["col-span-6 col-start-4", "col-span-6 col-start-1", "col-span-6"],
    4: [
      "col-span-5 col-start-2",
      "col-span-5",
      "col-span-6 col-start-1",
      "col-span-5",
    ],
    5: fiveGroupLayout,
    6: [...fiveGroupLayout, "col-span-5 col-start-5"],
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
        `
          grid grid-cols-1 items-center gap-1
          @min-[14rem]/map:grid-cols-2
        `,
        layout && "@min-[22rem]/map:grid-cols-12",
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
        {@const name =
          m.polis_analysis_group_accessible({
            group: group.name,
            count,
            percent,
          }) + (mine ? `, ${m.polis_analysis_me()}` : "")}
        {@const gridClass = [
          "grid min-w-0 grid-cols-1 place-items-center",
          layout && [layout[i], "@max-[22rem]/map:col-auto"],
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
              "
            />
          {/if}
          <span
            class={[
              `
                pointer-events-none col-start-1 row-start-1 flex w-max flex-col
                items-center gap-[clamp(.125rem,.5cqw,.25rem)]
                rounded-[clamp(.5rem,2cqw,1rem)] border
                px-[clamp(.25rem,1.25cqw,1rem)] py-[clamp(.25rem,1.5cqw,.75rem)]
                text-center text-sm/tight text-ink-dark
                @min-[24rem]/map:text-base/5
              `,
              layout ? "max-w-9/10" : "max-w-full",
              active
                ? "border-primary-base bg-primary-lightest shadow-md"
                : "border-sky-lighter bg-sky-white/95 shadow-sm",
            ]}
          >
            <strong class="line-clamp-2 max-w-full font-semibold wrap-anywhere"
              >{group.name}</strong
            >
            <span
              class="
                max-w-full text-xs wrap-anywhere text-ink-base
                @min-[24rem]/map:text-sm
              "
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
                  @min-[24rem]/map:text-sm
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
