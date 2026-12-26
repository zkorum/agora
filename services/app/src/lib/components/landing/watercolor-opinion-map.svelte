<script lang="ts">
  import {
    formatExactAmount,
    formatPercent,
  } from "$logic/shared/format-amount.js";

  interface Group {
    label: string;
    bounds: { cx: number; cy: number; rx: number; ry: number };
    points: number[][];
  }

  interface Props {
    idPrefix: string;
    groups: Group[];
    unclustered?: number[][];
    unclusteredLabel?: string;
  }

  let {
    idPrefix,
    groups,
    unclustered = [],
    unclusteredLabel,
  }: Props = $props();

  const total = $derived(
    groups.reduce(
      (count, group) => count + group.points.length,
      unclustered.length,
    ),
  );

  const palette = [
    {
      tone: "purple",
      dot: "bg-primary-base",
      border: "border-primary-base/30",
    },
    { tone: "blue", dot: "bg-brand-blue", border: "border-brand-blue/30" },
    { tone: "green", dot: "bg-[#63a97f]", border: "border-[#63a97f]/30" },
  ];
</script>

<div
  class="
    relative h-52 overflow-hidden rounded-xl border border-border bg-sky-white
    shadow-sm
    sm:h-[280px]
  "
>
  <div
    class="pointer-events-none absolute inset-x-3 top-1/2 h-px bg-border/45"
    aria-hidden="true"
  ></div>
  <div
    class="pointer-events-none absolute inset-y-3 left-1/2 w-px bg-border/45"
    aria-hidden="true"
  ></div>
  <svg
    class="pointer-events-none absolute inset-0 size-full opacity-85"
    viewBox="0 0 820 290"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <defs>
      <filter
        id="{idPrefix}-purple-wash"
        x="-40%"
        y="-40%"
        width="180%"
        height="180%"
      >
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.012"
          numOctaves="2"
          seed="7"
          result="noise"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale="18"
          xChannelSelector="R"
          yChannelSelector="G"
        />
        <feGaussianBlur stdDeviation="5" />
      </filter>
      <filter
        id="{idPrefix}-blue-wash"
        x="-40%"
        y="-40%"
        width="180%"
        height="180%"
      >
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.014"
          numOctaves="2"
          seed="21"
          result="noise"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale="16"
          xChannelSelector="R"
          yChannelSelector="G"
        />
        <feGaussianBlur stdDeviation="5" />
      </filter>
      <filter
        id="{idPrefix}-green-wash"
        x="-40%"
        y="-40%"
        width="180%"
        height="180%"
      >
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.013"
          numOctaves="2"
          seed="32"
          result="noise"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale="16"
          xChannelSelector="R"
          yChannelSelector="G"
        />
        <feGaussianBlur stdDeviation="5" />
      </filter>
      <radialGradient id="{idPrefix}-purple-gradient">
        <stop offset="0" stop-color="#b3a1f4" stop-opacity="0.6" />
        <stop offset="0.7" stop-color="#cbbdf8" stop-opacity="0.4" />
        <stop offset="1" stop-color="#dcd2fa" stop-opacity="0.14" />
      </radialGradient>
      <radialGradient id="{idPrefix}-blue-gradient">
        <stop offset="0" stop-color="#9dc0f7" stop-opacity="0.6" />
        <stop offset="0.7" stop-color="#b9d3fa" stop-opacity="0.4" />
        <stop offset="1" stop-color="#d4e4fc" stop-opacity="0.14" />
      </radialGradient>
      <radialGradient id="{idPrefix}-green-gradient">
        <stop offset="0" stop-color="#9acba9" stop-opacity="0.6" />
        <stop offset="0.7" stop-color="#c2e0c8" stop-opacity="0.4" />
        <stop offset="1" stop-color="#deeee1" stop-opacity="0.14" />
      </radialGradient>
    </defs>
    {#each groups as group, index (group.label)}
      {@const { tone } = palette[index]}
      <ellipse
        {...group.bounds}
        fill="url(#{idPrefix}-{tone}-gradient)"
        filter="url(#{idPrefix}-{tone}-wash)"
      />
    {/each}
  </svg>

  <div class="absolute inset-0" aria-hidden="true">
    {#each groups as group, index (group.label)}
      {@const { cx, cy, rx, ry } = group.bounds}
      {@const color = palette[index]}
      <div
        class="
          absolute top-(--group-y) left-(--group-x) h-(--group-height)
          w-(--group-width)
        "
        style:--group-x={`${((cx - rx) / 820) * 100}%`}
        style:--group-y={`${((cy - ry) / 290) * 100}%`}
        style:--group-width={`${((2 * rx) / 820) * 100}%`}
        style:--group-height={`${((2 * ry) / 290) * 100}%`}
      >
        {#each group.points as point (point)}
          <span
            class="
              absolute top-(--y) left-(--x) size-1.5 -translate-1/2 rounded-full
              opacity-75
              sm:size-2
              {color.dot}"
            style:--x={`${point[0]}%`}
            style:--y={`${point[1]}%`}
            aria-hidden="true"
          ></span>
        {/each}
      </div>
    {/each}
  </div>
  {#if unclustered.length}
    {#each unclustered as point (point)}
      <span
        class="
          absolute top-(--y) left-(--x) size-1.5 -translate-1/2 rounded-full
          bg-muted-foreground/55
        "
        style:--x={`${point[0]}%`}
        style:--y={`${point[1]}%`}
        aria-hidden="true"
      ></span>
    {/each}
  {/if}
</div>
<ul class="mt-3 flex flex-wrap gap-2" role="list">
  {#each groups as group, index (group.label)}
    <li
      class="
        inline-flex max-w-full items-center gap-2 rounded-full border
        {palette[index].border}
        bg-sky-white/75 px-3 py-2 text-xs font-medium text-ink-base
        sm:text-sm
      "
    >
      <span
        class="
          size-2.5 shrink-0 rounded-full
          {palette[index].dot}"
        aria-hidden="true"
      ></span>
      <span
        >{group.label} · {formatExactAmount(
          group.points.length,
        )}{#if unclustered.length}
          ({formatPercent(group.points.length / total)}){/if}</span
      >
    </li>
  {/each}
  {#if unclusteredLabel}
    <li
      class="
        inline-flex items-center gap-2 rounded-full border border-border
        bg-sky-white/75 px-3 py-2 text-xs text-secondary-foreground
        sm:text-sm
      "
    >
      <span
        class="size-2.5 shrink-0 rounded-full bg-muted-foreground/55"
        aria-hidden="true"
      ></span>
      {unclusteredLabel}
    </li>
  {/if}
</ul>
