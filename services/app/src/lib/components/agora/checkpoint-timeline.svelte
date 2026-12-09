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
  }: {
    checkpoints: readonly Checkpoint[];
    selectedCheckpoint: Checkpoint | undefined;
    closed: boolean;
    oncheckpoint: (checkpoint: Checkpoint | undefined) => void;
  } = $props();

  const uid = $props.id();
  const dayFormat = new Intl.DateTimeFormat(getLocale(), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const currentLabel = $derived(
    closed ? m.conversation_status_closed() : m.polis_controls_now(),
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
  const live = $derived(!closed && selectedCheckpoint === undefined);
  const playbackLabel = $derived(
    live ? m.polis_controls_pause_label() : m.polis_controls_live_label(),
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

<fieldset class="m-0 max-w-160 min-w-0 border-0 pt-2">
  <legend class="sr-only">{m.polis_controls_timeline()}</legend>
  <div class="flex min-w-0 items-start gap-x-1">
    {#if checkpoints.length}
      <Button
        variant="quiet"
        size="icon"
        class="mt-4 min-h-11 min-w-11"
        disabled={index <= 0}
        aria-label={m.polis_controls_previous()}
        title={m.polis_controls_previous()}
        onclick={() => {
          oncheckpoint(points[index - 1].checkpoint);
        }}
      >
        <Icon name="back" />
      </Button>
    {/if}
    <div
      class="
        group/rail min-w-0 flex-initial scrollbar-none overflow-x-auto
        select-none
        data-pannable:cursor-grab
        data-pannable:data-dragging:cursor-grabbing
        [&::-webkit-scrollbar]:hidden
      "
      {@attach panCheckpointRail}
    >
      <div class="flex w-max">
        {#each points as item, i (item.checkpoint?.id)}
          {@const selected = i === index}
          {@const liveNow = !item.checkpoint && live}
          <div
            class="
              relative w-16 shrink-0
              @min-[34rem]/report:w-20
              @min-[48rem]/report:w-24
            "
            {@attach selected && revealCheckpoint}
          >
            {#if i < points.length - 1}
              <span
                aria-hidden="true"
                class={[
                  `
                    pointer-events-none absolute inset-s-1/2 top-9.5 h-0.5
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
                relative z-1 grid w-full cursor-pointer grid-rows-[1rem_2.75rem]
                justify-items-center rounded-md px-0.5 text-center
                group-data-dragging/rail:cursor-grabbing
                group-data-pannable/rail:cursor-grab
                hover:bg-primary-lightest/35
                focus-visible:outline-2 focus-visible:-outline-offset-2
                focus-visible:outline-primary-base
                disabled:cursor-default
              "
              disabled={checkpoints.length === 0}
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
                  class="row-start-1 text-sm/4 font-semibold text-ink-darkest"
                  >{item.label}</span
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
              <span
                aria-hidden="true"
                class={[
                  "relative row-start-2 size-3 self-center rounded-full",
                  liveNow
                    ? `
                      bg-checkpoint-live shadow-checkpoint-live
                      motion-safe:animate-checkpoint-beat
                    `
                    : selected
                      ? `
                        border-2 border-sky-white bg-primary-base ring-2
                        ring-primary-base
                      `
                      : "border-2 border-ink-light bg-sky-white",
                ]}
              >
                {#if liveNow}
                  <span
                    class="
                      pointer-events-none absolute inset-[-0.42rem] hidden
                      rounded-full bg-checkpoint-live/16
                      motion-safe:block motion-safe:animate-checkpoint-wave
                    "
                  ></span>
                  <span
                    class="
                      pointer-events-none absolute inset-[-0.72rem] hidden
                      rounded-full bg-checkpoint-live/16
                      motion-safe:block motion-safe:animate-checkpoint-wave
                      motion-safe:[animation-delay:0.5s]
                    "
                  ></span>
                {/if}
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
    {#if checkpoints.length}
      <Button
        variant="quiet"
        size="icon"
        class="mt-4 min-h-11 min-w-11"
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
    {#if !closed && checkpoints.length > 0}
      <Button
        variant="unstyled"
        class="
          mt-4 inline-flex min-h-11 w-21 shrink-0 cursor-pointer items-center
          justify-center gap-1 rounded-lg px-2 text-center text-sm font-normal
          wrap-anywhere text-ink-dark
          hover:bg-sky-lightest
          focus-visible:bg-sky-lightest focus-visible:outline-2
          focus-visible:outline-offset-2 focus-visible:outline-ink-dark
        "
        aria-label={playbackLabel}
        title={playbackLabel}
        onclick={() => {
          oncheckpoint(live ? checkpoints[checkpoints.length - 1] : undefined);
        }}
      >
        <span
          aria-hidden="true"
          class={[
            "size-4 shrink-0",
            live ? "icon-[lucide--circle-pause]" : "icon-[lucide--circle-play]",
          ]}
        ></span>
        {live ? m.polis_controls_pause() : m.polis_controls_live()}
      </Button>
    {/if}
  </div>
  <span class="sr-only" role="status">{checkpointLabel ?? currentLabel}</span>
</fieldset>
