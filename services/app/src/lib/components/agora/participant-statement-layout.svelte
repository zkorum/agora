<script lang="ts">
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import Select from "$ui/shared/select.svelte";

  import type {
    ParticipantStatementControls,
    ParticipantStatementFilter,
  } from "./view-types.js";

  let {
    dir,
    tabBarHeight,
    controls,
    filterOpen = $bindable(false),
    composerTrigger = $bindable(null),
    panels,
  }: {
    dir: "ltr" | "rtl";
    tabBarHeight: number;
    controls: ParticipantStatementControls | undefined;
    filterOpen?: boolean;
    composerTrigger?: HTMLElement | null;
    panels: Snippet;
  } = $props();

  const toolbarId = $props.id();
  const desktop = new MediaQuery(desktopMediaQueries.md);
  const floating = $derived(!desktop.current && tabBarHeight > 0);
  let pinnedHeight = $state(0);
  let listUnderToolbar = $state(false);

  function observeList(list: HTMLElement) {
    const pane = list.closest("main");
    const toolbar = document.getElementById(toolbarId);
    if (!toolbar) return;
    const stickyTop = tabBarHeight;
    let observer: IntersectionObserver | undefined;
    const measure = () => {
      const available =
        pane?.clientHeight ?? document.documentElement.clientHeight;
      const height = toolbar.offsetHeight;
      const stickyBottom = stickyTop + height;
      observer?.takeRecords();
      observer?.disconnect();
      // Short and enlarged layouts should not lose a third of their pane
      // to two sticky bars.
      pinnedHeight = stickyBottom * 3 <= available ? height : 0;
      if (!pinnedHeight) {
        listUnderToolbar = false;
        return;
      }
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries)
            listUnderToolbar = entry.intersectionRatio > 0;
        },
        {
          root: pane,
          rootMargin: `0px 0px ${stickyBottom - available}px 0px`,
          threshold: Number.EPSILON,
        },
      );
      // Observe the list itself so a single long scroll cannot jump past
      // a sentinel without reporting overlap.
      observer.observe(list);
    };
    const resize = new ResizeObserver(measure);
    if (pane) resize.observe(pane);
    else window.addEventListener("resize", measure);
    resize.observe(toolbar, { box: "border-box" });
    return () => {
      if (!pane) window.removeEventListener("resize", measure);
      resize.disconnect();
      observer?.takeRecords();
      observer?.disconnect();
      pinnedHeight = 0;
      listUnderToolbar = false;
    };
  }
</script>

{#if controls}
  <div
    id={toolbarId}
    class={[
      `
        flex max-w-full min-w-0 flex-wrap items-center justify-end gap-2
        md:border-b md:bg-sky-off-white md:py-1
      `,
      pinnedHeight > 0 && "sticky top-(--analysis-sticky-top) z-10",
      listUnderToolbar ? "md:border-sky-light" : "md:border-transparent",
    ]}
  >
    <Select
      type="single"
      items={controls.items}
      {dir}
      bind:open={filterOpen}
      value={controls.value}
      triggerProps={{ "aria-label": m.polis_filter_title() }}
      triggerClass="
        border-none enabled:bg-transparent enabled:text-ink-light
        enabled:hover:bg-sky-lighter enabled:focus-visible:ring-primary-base
        focus-visible:outline-hidden pointer-fine:min-h-8 pointer-fine:py-1
      "
      placeholder={m.polis_filter_title()}
      contentClass="w-80"
      onValueChange={(next: ParticipantStatementFilter | undefined) => {
        if (next !== undefined) controls.onfilter(next);
      }}
    />
    {#if controls.add}
      {@const add = controls.add}
      <Button
        variant="tinted-outline"
        size="control"
        class={[
          "min-h-11 max-w-full whitespace-normal",
          floating &&
            `
              inset-s-[15px] mx-auto w-md justify-start rounded-xl text-start
              disabled:text-sky-dark disabled:opacity-100
            `,
        ]}
        data-workspace-floating-action={floating ? "" : undefined}
        bind:ref={composerTrigger}
        aria-haspopup="dialog"
        disabled={add.disabled}
        aria-busy={add.busy}
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
          add.open(event.currentTarget);
        }}
      >
        {#if floating}
          <span class="icon-[lucide--pencil] size-4 shrink-0" aria-hidden="true"
          ></span>
        {:else}
          <Icon name="plus" size={16} />
        {/if}
        {m.participant_statement_add()}
      </Button>
    {/if}
  </div>
{/if}
<div
  class={[
    controls &&
      `
        mt-1
        md:mt-2
        [&_:is(button,input,a,[tabindex])]:scroll-mt-[calc(var(--analysis-sticky-top,0px)+var(--statement-sticky-height)+6px)]
      `,
  ]}
  style:--statement-sticky-height={`${pinnedHeight}px`}
  {@attach controls && desktop.current && tabBarHeight > 0 && observeList}
>
  {@render panels()}
</div>
