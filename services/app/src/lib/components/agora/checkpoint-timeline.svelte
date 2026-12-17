<script
  lang="ts"
  generics="Checkpoint extends { id: string | number; day: string; name: string; reason: string }"
>
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import { panCheckpointRail, revealCheckpoint } from "./checkpoint-rail.js";

  let {
    checkpoints,
    selectedCheckpoint,
    closed,
    oncheckpoint,
    playback,
  }: {
    checkpoints: readonly Checkpoint[];
    selectedCheckpoint: Checkpoint | undefined;
    closed: boolean;
    oncheckpoint: (checkpoint: Checkpoint | undefined) => void;
    playback?: { paused: boolean; ontoggle: () => void };
  } = $props();

  const uid = $props.id();
  const dayFormat = new Intl.DateTimeFormat(getLocale(), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const hasHistory = $derived(checkpoints.length > 0);
  const currentLabel = $derived(
    closed
      ? m.conversation_status_closed()
      : playback?.paused
        ? m.polis_controls_paused()
        : m.polis_controls_now(),
  );
  const points = $derived([
    ...checkpoints.map((checkpoint, index) => {
      const date = dayFormat.format(new Date(checkpoint.day));
      return {
        checkpoint,
        label: m.polis_controls_checkpoint_label({
          name: checkpoint.name,
          date,
        }),
        dayHeading:
          checkpoint.day === checkpoints[index - 1]?.day ? undefined : date,
      };
    }),
    { checkpoint: undefined, label: currentLabel, dayHeading: undefined },
  ]);
  const index = $derived(
    points.findIndex((p) => p.checkpoint?.id === selectedCheckpoint?.id),
  );
  const checkpointLabel = $derived(
    selectedCheckpoint && points[index]
      ? m.polis_controls_checkpoint_status({ checkpoint: points[index].label })
      : undefined,
  );
  const live = $derived(
    !closed && selectedCheckpoint === undefined && !playback?.paused,
  );
  const playbackLabel = $derived(
    live
      ? playback
        ? m.polis_controls_pause()
        : m.polis_controls_pause_label()
      : m.polis_controls_live_label(),
  );

  function navigateMarker({
    event,
    position,
  }: {
    event: KeyboardEvent;
    position: number;
  }) {
    const target = event.currentTarget;
    if (
      !(target instanceof HTMLElement) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const forward = getComputedStyle(target).direction === "rtl" ? -1 : 1;
    let destination: number;
    switch (event.key) {
      case "ArrowRight":
        destination = position + forward;
        break;
      case "ArrowLeft":
        destination = position - forward;
        break;
      case "Home":
        destination = 0;
        break;
      case "End":
        destination = points.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    if (destination < 0 || destination >= points.length) return;
    const point = points[destination];
    document
      .getElementById(`${uid}-point-${destination}`)
      ?.focus({ preventScroll: true });
    oncheckpoint(point.checkpoint);
  }
</script>

{#snippet dot(selected: boolean, active: boolean)}
  <span
    aria-hidden="true"
    class={[
      `
        relative size-2.5 rounded-full
        group-hover/point:ring-4 group-hover/point:ring-primary-base/15
        group-focus-visible/point:outline-2
        group-focus-visible/point:outline-offset-4
        group-focus-visible/point:outline-primary-dark
      `,
      active
        ? `
          bg-checkpoint-live ring-2 ring-checkpoint-live/20
          motion-safe:animate-checkpoint-beat
        `
        : selected
          ? "bg-primary-base ring-2 ring-primary-base/20"
          : `
            border-2 border-ink-light bg-sky-white
            group-hover/point:border-primary-base
          `,
    ]}
  ></span>
{/snippet}

{#snippet playbackControl()}
  {#if !closed && (playback !== undefined || hasHistory)}
    <Button
      variant="unstyled"
      class={[
        `
          inline-flex min-h-11 w-21 max-w-full shrink-0 cursor-pointer
          items-center justify-center gap-1 rounded-lg px-2 text-center text-sm
          font-normal wrap-anywhere text-ink-dark
          hover:bg-sky-lightest
          focus-visible:bg-sky-lightest focus-visible:outline-2
          focus-visible:outline-offset-2 focus-visible:outline-ink-dark
          @max-[14.5rem]/timeline:w-11
        `,
        hasHistory &&
          `
            mt-2.5
            @max-[16.5rem]/timeline:mx-auto @max-[16.5rem]/timeline:mt-0
          `,
      ]}
      aria-label={playbackLabel}
      title={playbackLabel}
      onclick={() => {
        if (playback) playback.ontoggle();
        else
          oncheckpoint(live ? checkpoints[checkpoints.length - 1] : undefined);
      }}
    >
      <span
        aria-hidden="true"
        class={[
          `
            size-4 shrink-0
            @max-[14.5rem]/timeline:size-5
          `,
          live ? "icon-[lucide--circle-pause]" : "icon-[lucide--circle-play]",
        ]}
      ></span>
      <span class="@max-[14.5rem]/timeline:hidden">
        {live ? m.polis_controls_pause() : m.polis_controls_live()}
      </span>
    </Button>
  {/if}
{/snippet}

<fieldset
  class={[
    "@container/timeline order-first m-0 min-w-0 border-0 p-0",
    hasHistory
      ? `
        max-w-160 flex-[1_1_17rem] [--point-width:5rem]
        @min-[48rem]/report:[--point-width:6rem]
      `
      : playback && !closed
        ? "max-w-104 flex-[1_1_11rem]"
        : "max-w-80 flex-[1_1_10rem]",
  ]}
>
  <legend class="sr-only">{m.polis_controls_timeline()}</legend>
  <!-- Reserve one whole point before wrapping playback, then the arrows. -->
  <div
    class={[
      "flex min-w-0 flex-wrap gap-x-1",
      hasHistory
        ? `
          items-start
          @max-[11rem]/timeline:justify-center
        `
        : "items-center",
    ]}
  >
    {#if !hasHistory}
      <!-- Start is a visual origin, never an addressable checkpoint. -->
      <div
        class="
          grid min-w-0 flex-[1_1_8rem] grid-cols-2 items-end gap-y-2 text-center
          text-sm/4 wrap-anywhere
          @max-[14.5rem]/timeline:text-xs/4
        "
      >
        <span aria-hidden="true" class="w-20 max-w-full text-ink-base"
          >{m.polis_controls_start()}</span
        >
        <span
          class="
            w-20 max-w-full justify-self-end font-semibold text-ink-darkest
          ">{currentLabel}</span
        >
        <span
          aria-hidden="true"
          class="relative col-span-2 flex items-center justify-between"
        >
          <span class="absolute inset-x-[min(25%,2.5rem)] h-0.5 bg-sky-base"
          ></span>
          <span class="flex w-20 justify-center"
            >{@render dot(false, false)}</span
          >
          <span class="flex w-20 justify-center">{@render dot(true, live)}</span
          >
        </span>
      </div>
    {:else}
      <Button
        variant="quiet"
        size="icon"
        class="
          mt-2.5 min-h-11 min-w-11
          @max-[11rem]/timeline:mt-0
        "
        disabled={index <= 0}
        aria-label={m.polis_controls_previous()}
        title={m.polis_controls_previous()}
        onclick={() => {
          oncheckpoint(points[index - 1].checkpoint);
        }}
      >
        <Icon name="back" />
      </Button>
      <div
        class="
          group/rail max-w-max min-w-0 grow basis-(--point-width) scrollbar-none
          overflow-x-auto select-none
          data-pannable:cursor-grab
          data-pannable:data-dragging:cursor-grabbing
          @max-[11rem]/timeline:order-first @max-[11rem]/timeline:basis-full
          [&::-webkit-scrollbar]:hidden
        "
        {@attach panCheckpointRail}
      >
        <div class="flex w-max">
          {#each points as item, i (item.checkpoint?.id)}
            {@const selected = i === index}
            {@const liveNow = !item.checkpoint && live}
            <div
              class="relative w-(--point-width) shrink-0"
              {@attach selected && revealCheckpoint}
            >
              {#if i < points.length - 1}
                <span
                  aria-hidden="true"
                  class={[
                    `
                      pointer-events-none absolute inset-s-1/2 top-8 h-0.5
                      w-full -translate-y-1/2
                    `,
                    i < index ? "bg-primary-base" : "bg-sky-base",
                  ]}
                ></span>
              {/if}
              <Button
                variant="unstyled"
                id={`${uid}-point-${i}`}
                class="
                  group/point relative z-1 grid w-full cursor-pointer
                  grid-rows-[1rem_2rem] justify-items-center px-0.5 text-center
                  group-data-dragging/rail:cursor-grabbing
                  group-data-pannable/rail:cursor-grab
                  focus-visible:outline-none
                "
                aria-current={selected ? "step" : undefined}
                aria-label={item.label}
                title={item.label}
                aria-describedby={selected && item.checkpoint
                  ? `${uid}-reason`
                  : undefined}
                tabindex={selected ? 0 : -1}
                onkeydown={(event: KeyboardEvent) => {
                  navigateMarker({ event, position: i });
                }}
                onclick={() => {
                  oncheckpoint(item.checkpoint);
                }}
              >
                {#if !item.checkpoint}
                  <span
                    class="
                      row-start-1 text-xs/4 font-semibold text-ink-darkest
                    ">{item.label}</span
                  >
                {:else if item.dayHeading}
                  <time
                    datetime={item.checkpoint.day}
                    class="
                      row-start-1 text-xs/4 font-medium whitespace-nowrap
                      text-ink-base
                    ">{item.dayHeading}</time
                  >
                {/if}
                <span class="row-start-2 flex self-center">
                  {@render dot(selected, liveNow)}
                </span>
                {#if selected && item.checkpoint}
                  <span
                    id={`${uid}-reason`}
                    class="
                      row-start-3 pb-2 text-xs/4 font-semibold text-balance
                      wrap-anywhere text-ink-dark
                    ">{item.checkpoint.reason}</span
                  >
                {/if}
              </Button>
            </div>
          {/each}
        </div>
      </div>
      <Button
        variant="quiet"
        size="icon"
        class="
          mt-2.5 min-h-11 min-w-11
          @max-[11rem]/timeline:mt-0
        "
        disabled={index >= points.length - 1}
        aria-label={m.polis_controls_next()}
        title={m.polis_controls_next()}
        onclick={() => {
          oncheckpoint(points[index + 1].checkpoint);
        }}
      >
        <Icon name="forward" />
      </Button>
    {/if}
    {@render playbackControl()}
  </div>
  <span class="sr-only" role="status">{checkpointLabel ?? currentLabel}</span>
</fieldset>
