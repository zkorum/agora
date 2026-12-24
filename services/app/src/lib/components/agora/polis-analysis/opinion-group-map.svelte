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
  const pair = ["col-span-5 col-start-2", "col-span-5"];
  const third = "col-span-6 @min-[16rem]/map:col-span-4";
  const layouts: Readonly<Partial<Record<number, readonly string[]>>> = {
    2: ["col-span-6", "col-span-6 pt-[6.5cqw] [&>img]:w-9/10"],
    3: [
      "col-span-6 col-start-4 @min-[16rem]/map:pointer-events-none @min-[16rem]/map:z-10 @min-[16rem]/map:-mb-[13cqw]",
      "col-span-6 col-start-1",
      "col-span-6 pt-[6.5cqw]",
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

  type Shape = [
    x: number,
    y: number,
    width: number,
    height: number,
    edge: string,
  ];

  function pack({
    width,
    rows,
  }: {
    width: number;
    rows: [bottom: number, shapes: Shape[]][];
  }) {
    const size = (value: number) => `${(100 * value) / width}cqw`;
    return rows.flatMap(([bottom, shapes], index) => {
      const start = rows[index - 1]?.[0] ?? 0;
      return shapes.map(([x, y, w, h, edge]) => {
        const offset = 2 * y + h - start - bottom;
        return {
          row: index + 1,
          x: size(x),
          width: size(w),
          height: size(bottom - start - Math.abs(offset)),
          before: size(Math.max(0, offset)),
          after: size(Math.max(0, -offset)),
          edge: `polygon(${edge})`,
        };
      });
    });
  }

  const packedLayouts: Partial<Record<number, ReturnType<typeof pack>>> = {
    4: pack({
      width: 186,
      rows: [
        [
          88,
          [
            [
              5,
              4,
              93,
              88,
              "93% 19%,55% 1%,1% 33%,8% 78%,20% 92%,87% 100%,99% 83%",
            ],
            [
              95,
              0,
              87,
              93,
              "7% 84%,0% 13%,22% 0%,96% 12%,100% 54%,89% 71%,58% 100%",
            ],
          ],
        ],
        [
          172,
          [
            [0, 89, 100, 83, "92% 10%,99% 75%,64% 99%,4% 60%,0% 22%,29% 0%"],
            [
              99,
              84,
              87,
              86,
              "1% 18%,14% 1%,80% 24%,95% 41%,99% 81%,69% 99%,8% 80%",
            ],
          ],
        ],
      ],
    }),
    5: pack({
      width: 259,
      rows: [
        [
          91,
          [
            [20, 0, 105, 80, "1% 17%,27% 1%,82% 13%,99% 51%,90% 99%,22% 100%"],
            [
              118,
              12,
              106,
              92,
              "11% 29%,1% 76%,50% 99%,100% 83%,81% 22%,28% 1%",
            ],
          ],
        ],
        [
          182,
          [
            [
              0,
              83,
              91,
              98,
              "8% 89%,21% 99%,88% 82%,99% 53%,79% 1%,46% 1%,0% 28%",
            ],
            [77, 84, 97, 83, "92% 26%,40% 1%,1% 2%,20% 61%,51% 100%,99% 96%"],
            [
              173,
              93,
              86,
              89,
              "0% 18%,9% 84%,29% 96%,63% 100%,92% 78%,100% 27%,62% 1%",
            ],
          ],
        ],
      ],
    }),
    6: pack({
      width: 235,
      rows: [
        [
          68,
          [
            [0, 0, 102, 74, "62% 99%,99% 60%,87% 22%,76% 10%,45% 1%,1% 70%"],
            [92, 12, 111, 69, "12% 47%,72% 99%,99% 88%,74% 18%,29% 1%,1% 6%"],
          ],
        ],
        [
          135,
          [
            [0, 61, 77, 94, "75% 15%,100% 74%,65% 99%,3% 85%,1% 10%,25% 0%"],
            [62, 52, 100, 77, "1% 34%,36% 0%,100% 43%,97% 99%,19% 99%"],
            [
              162,
              78,
              73,
              84,
              "4% 9%,0% 66%,13% 78%,51% 99%,99% 93%,87% 22%,65% 1%,46% 0%",
            ],
          ],
        ],
        [
          194,
          [[52, 137, 120, 57, "23% 2%,1% 44%,23% 96%,72% 99%,100% 19%,91% 1%"]],
        ],
      ],
    }),
  };
  const packed = $derived(
    groups.every((group) => group.name.length <= 16)
      ? packedLayouts[groups.length]
      : undefined,
  );
</script>

{#if groups.length}
  <div
    role="group"
    aria-label={label ?? m.polis_analysis_map()}
    class="@container/map isolate mx-auto w-full max-w-104 self-start"
  >
    <div
      class={[
        "mx-auto grid gap-1",
        packed && "@min-[18rem]/map:gap-0",
        groups.length === 3 ? "items-start" : "items-center",
        layout
          ? [
              "@container grid-cols-12",
              groups.length <= 3 || (packed && groups.length === 4)
                ? "w-11/12 max-w-[max(16.5rem,80%,150%-15rem)]"
                : "max-w-[max(18rem,90%,150%-13rem)]",
            ]
          : `
            grid-cols-1
            @min-[14rem]/map:grid-cols-2
          `,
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
        {@const top = groups.length === 3 && i === 0}
        {@const shape = packed?.[i]}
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
          shape &&
            `
            @min-[18rem]/map:pointer-events-none @min-[18rem]/map:relative
            @min-[18rem]/map:col-[1/-1] @min-[18rem]/map:row-start-(--row)
            @min-[18rem]/map:ms-(--x) @min-[18rem]/map:mt-(--before)
            @min-[18rem]/map:mb-(--after) @min-[18rem]/map:min-h-(--height)
            @min-[18rem]/map:w-(--width) @min-[18rem]/map:justify-self-start
            @min-[18rem]/map:py-0.5
          `,
        ]}
        {#snippet badge()}
          {#if layout}
            <img
              src={art[
                `../../../assets/agora/opinion-groups/cluster${groups.length}-${i + 1}-${active ? "on" : "off"}-v2.svg`
              ]}
              alt=""
              draggable="false"
              class={[
                `
                  col-start-1 row-start-1 block h-auto w-full
                  @max-[12rem]/map:hidden
                  rtl:-scale-x-100
                `,
                top
                  ? `
                    pointer-events-auto
                    [clip-path:polygon(0_56%,4%_73%,61%_100%,86%_83%,100%_27%,77%_6%,29%_0)]
                  `
                  : shape
                    ? `
                      @min-[18rem]/map:pointer-events-auto
                      @min-[18rem]/map:absolute @min-[18rem]/map:top-1/2
                      @min-[18rem]/map:-translate-y-1/2
                      @min-[18rem]/map:[clip-path:var(--edge)]
                    `
                    : "pointer-events-none",
              ]}
            />
          {/if}
          <span
            class={[
              `
                z-10 col-start-1 row-start-1 flex w-max max-w-full flex-col
                items-center gap-0.5 rounded-lg border p-1 text-center
                text-sm/tight text-ink-dark
                @max-[12rem]/map:w-full
              `,
              top || shape ? "pointer-events-auto" : "pointer-events-none",
              shape &&
                (groups.length === 6 && i === 2
                  ? `
                    @min-[18rem]/map:relative @min-[18rem]/map:inset-e-[4cqw]
                    @min-[18rem]/map:max-w-[88%]
                  `
                  : "@min-[18rem]/map:max-w-4/5"),
              groups.length === 3 && "@min-[16rem]/map:my-[14cqw]",
              active
                ? "border-primary-base bg-primary-lightest shadow-md"
                : "border-sky-lighter bg-sky-white/95 shadow-sm",
            ]}
          >
            <strong
              class={[
                `
                  max-w-full text-[clamp(.6875rem,7.5cqw,.875rem)] font-semibold
                  text-balance hyphens-auto
                `,
                onselect && "line-clamp-3",
                /\s/.test(group.name) ? "wrap-anywhere" : "break-all",
              ]}>{group.name}</strong
            >
            <span
              class="
                max-w-full text-[clamp(.625rem,6.5cqw,.75rem)] wrap-anywhere
                text-ink-base
              "
              ><span
                class="icon-[lucide--users] align-[-.125em]"
                aria-hidden="true"
              ></span>
              {count} ({percent})</span
            >
            {#if mine}<span
                class="
                  flex items-center gap-1 text-[clamp(.625rem,6.5cqw,.75rem)]
                  font-semibold text-primary-dark
                "
                ><span class="icon-[lucide--user-round]" aria-hidden="true"
                ></span>{m.polis_analysis_me()}</span
              >{/if}
          </span>
        {/snippet}
        <div
          class="contents"
          style:--row={shape?.row}
          style:--x={shape?.x}
          style:--width={shape?.width}
          style:--height={shape?.height}
          style:--before={shape?.before}
          style:--after={shape?.after}
          style:--edge={shape?.edge}
        >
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
        </div>
      {/each}
    </div>
  </div>
{/if}
