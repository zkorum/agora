<script module lang="ts">
  const backgrounds = {
    gathering: "bg-yellow-lightest",
    polis: "bg-primary-lightest",
    prioritizing: "bg-green-lightest",
  };
  const pop =
    "origin-center [transform-box:fill-box] motion-safe:animate-activity-pop";
  const engagement =
    "ease-out motion-safe:transition-transform motion-safe:duration-200";
  const clusters = [
    { position: "translate(80 34)", color: "fill-primary-base", delay: "" },
    {
      position: "translate(36 87) rotate(32)",
      color: "fill-brand-blue",
      delay: "motion-safe:[animation-delay:80ms]",
    },
    {
      position: "translate(124 87) rotate(-24)",
      color: "fill-primary-light",
      delay: "motion-safe:[animation-delay:160ms]",
    },
  ];
  const rows = [
    { rank: 1, width: 74, opacity: 1, delay: "" },
    {
      rank: 2,
      width: 61,
      opacity: 0.9,
      delay: "motion-safe:[animation-delay:60ms]",
    },
    {
      rank: 3,
      width: 69,
      opacity: 0.7,
      delay: "motion-safe:[animation-delay:120ms]",
    },
    {
      rank: 4,
      width: 46,
      opacity: 0.5,
      delay: "motion-safe:[animation-delay:180ms]",
    },
  ];
</script>

<script lang="ts">
  import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";

  let { kind }: { kind: ConversationViewKind } = $props();
</script>

<span
  aria-hidden="true"
  class={[
    `
      flex h-22 justify-center px-8
      md:h-32
    `,
    backgrounds[kind],
  ]}
>
  <svg viewBox="0 0 160 128" class="size-full max-w-40">
    {#if kind === "gathering"}
      {#snippet sheet(front = false)}
        <rect
          width="69"
          height="57"
          rx="9"
          stroke-width="2"
          class={[
            "fill-sky-white",
            front ? "stroke-orange-400" : "stroke-yellow-lighter",
          ]}
        />
        <path
          d="M12 16h27M12 27h44M12 37h34"
          stroke-linecap="round"
          stroke-width="4"
          class="stroke-sky-light"
        />
      {/snippet}
      <g transform="translate(14 40) rotate(-13 34 28)">
        <g
          class={[
            engagement,
            "motion-safe:animate-activity-arrive",
            "card-engaged:translate-x-[-5px] card-engaged:translate-y-[-4px]",
          ]}
        >
          {@render sheet()}
        </g>
      </g>
      <g transform="translate(76 31) rotate(12 34 28)">
        <g
          class={[
            engagement,
            `
              motion-safe:animate-activity-arrive
              motion-safe:[animation-delay:65ms]
            `,
            "card-engaged:translate-x-[5px] card-engaged:translate-y-[-4px]",
          ]}
        >
          {@render sheet()}
        </g>
      </g>
      <g transform="translate(45 46) rotate(-3 34 28)">
        <g
          class="
            motion-safe:animate-activity-arrive
            motion-safe:[animation-delay:130ms]
          "
        >
          {@render sheet(true)}
        </g>
      </g>
      <g class={[pop, "motion-safe:[animation-delay:215ms]"]}>
        <circle
          cx="112"
          cy="94"
          r="15"
          class="fill-orange-400 stroke-sky-white"
          stroke-width="2"
        />
        <path
          d="M106 94h12m-6-6v12"
          stroke-width="3"
          stroke-linecap="round"
          class="stroke-sky-white"
        />
      </g>
    {:else if kind === "polis"}
      <path
        d="M80 34 36 87H124Z"
        fill="none"
        stroke-width="2"
        class="stroke-primary-lighter"
      />
      {#each clusters as cluster (cluster.position)}
        <g transform={cluster.position} class={cluster.color}>
          <g class={[pop, cluster.delay, engagement, "card-engaged:scale-110"]}>
            <circle r="26" fill-opacity="0.14" />
            <circle r="5" />
            <circle cx="-10" cy="-9" r="4" />
            <circle cx="4" cy="-14" r="3.5" />
            <circle cx="14" cy="-3" r="4.5" />
            <circle cx="10" cy="10" r="3.5" />
            <circle cx="-4" cy="14" r="4.5" />
            <circle cx="-15" cy="4" r="3.5" />
          </g>
        </g>
      {/each}
    {:else}
      {#each rows as row (row.rank)}
        <g
          transform="translate(16 {15 + (row.rank - 1) * 26})"
          opacity={row.opacity}
        >
          <g class={["motion-safe:animate-activity-arrive", row.delay]}>
            <rect
              width="128"
              height="21"
              rx="10.5"
              stroke-width="1.75"
              class={["fill-sky-white", row.rank === 1 && "stroke-green-base"]}
            />
            <text
              x="15"
              y="15"
              text-anchor="middle"
              class={[
                "text-xs font-bold",
                row.rank === 1 ? "fill-green-base" : "fill-sky-dark",
              ]}>{row.rank}</text
            >
            <rect
              x="29"
              y="8.5"
              width={row.width}
              height="4"
              rx="2"
              class={[
                engagement,
                `
                  origin-left fill-sky-light transform-fill
                  card-engaged:scale-x-115
                `,
              ]}
            />
          </g>
        </g>
      {/each}
    {/if}
  </svg>
</span>
