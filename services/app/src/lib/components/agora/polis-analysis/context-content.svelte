<script lang="ts">
  import { type Snippet, tick } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { observeParticipantStickyRow } from "$ui/agora/workspace-action-placement.js";
  import Select from "$ui/shared/select.svelte";

  import { portTop, scrollPort } from "./scroll-port.js";

  let {
    items,
    selected,
    label,
    onchange,
    scopeControl,
    children,
  }: {
    items: readonly { value: string; label: string }[];
    selected: string;
    label: string;
    onchange: (value: string) => void;
    scopeControl?: Snippet<[compact: boolean]>;
    children: Snippet<[pinned: boolean, merged: boolean]>;
  } = $props();
  let pinned = $state(false);
  let merged = $state(false);
  let height = $state(0);
  const positions = new SvelteMap<string, number>();
  let context:
    | { content: HTMLElement; port: HTMLElement; inset: () => number }
    | undefined;

  function observe(content: HTMLElement) {
    const port = scrollPort(content);
    const selector = content.querySelector<HTMLElement>("[data-context-row]");
    if (!selector) return;
    const inset = () => parseFloat(getComputedStyle(selector).top) || 0;
    context = { content, port, inset };
    let pending: number | undefined;
    const measure = () => {
      pending = undefined;
      const stickyInset = inset();
      const top = portTop(port) + stickyInset;
      const bounds = content.getBoundingClientRect();
      pinned = bounds.top <= top + 1 && bounds.bottom > top;
      const heading = content.querySelector("[data-scope-heading]");
      merged =
        pinned &&
        heading !== null &&
        heading.getBoundingClientRect().top <= top + selector.offsetHeight;
      height = port.clientHeight - stickyInset;
    };
    const update = () => {
      pending ??= requestAnimationFrame(measure);
    };
    const target = port === document.scrollingElement ? window : port;
    target.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(port);
    resize.observe(content);
    resize.observe(selector);
    update();
    return () => {
      context = undefined;
      target.removeEventListener("scroll", update);
      resize.disconnect();
      if (pending !== undefined) cancelAnimationFrame(pending);
    };
  }
  async function select(value: string | undefined) {
    if (!value || value === selected) return;
    // A selector above the sticky threshold should leave the map and caption in view.
    const view = pinned ? context : undefined;
    if (view)
      positions.set(
        selected,
        Math.max(
          0,
          portTop(view.port) +
            view.inset() -
            view.content.getBoundingClientRect().top,
        ),
      );
    onchange(value);
    if (!view) return;
    await tick();
    if (!view.content.isConnected || selected !== value) return;
    const base =
      view.port.scrollTop +
      view.content.getBoundingClientRect().top -
      portTop(view.port) -
      view.inset();
    view.port.scrollTop =
      base +
      Math.min(
        positions.get(value) ?? 0,
        Math.max(0, view.content.offsetHeight - 160),
      );
  }
</script>

<div
  {@attach observe}
  class={[
    "flex min-w-0 flex-col",
    scopeControl && "@max-[42.5rem]/report:min-h-(--detail-height)",
  ]}
  style:--detail-height={`${height}px`}
>
  <div
    data-context-row
    data-participant-sticky
    {@attach observeParticipantStickyRow}
    class={[
      `
        sticky top-(--analysis-sticky-top,0px) z-10 min-w-0 items-center
        justify-between gap-2 border-b border-sky-lighter bg-sky-lightest py-1
      `,
      pinned ? "flex" : "hidden",
      "@min-[42.5rem]/report:flex",
      pinned &&
        scopeControl &&
        `
          @max-[42.5rem]/report:gap-1 @max-[42.5rem]/report:bg-sky-white
          @max-[42.5rem]/report:py-0.5
        `,
    ]}
  >
    <div class="min-w-0 flex-1">
      <Select
        type="single"
        {items}
        value={selected}
        dir={getTextDirection()}
        triggerProps={{ "aria-label": label }}
        placeholder={label}
        triggerClass={pinned && scopeControl
          ? "max-w-full [&>span:first-child]:truncate @max-[42.5rem]/report:[&&]:min-h-8 @max-[42.5rem]/report:[&&]:border-0 @max-[42.5rem]/report:[&&]:bg-transparent @max-[42.5rem]/report:[&&]:px-2 @max-[42.5rem]/report:[&&]:py-1 @max-[42.5rem]/report:[&&]:text-primary-dark"
          : "max-w-full [&>span:first-child]:truncate"}
        onValueChange={select}
      />
    </div>
    {#if scopeControl && pinned}
      <div class={["max-w-[54%] min-w-0", "@min-[42.5rem]/report:hidden"]}
        >{@render scopeControl(true)}</div
      >
      {#if merged}<div
          class="
            hidden max-w-[54%] min-w-0
            @min-[42.5rem]/report:block
          ">{@render scopeControl(false)}</div
        >{/if}
    {/if}
  </div>
  {@render children(pinned, merged)}
</div>
