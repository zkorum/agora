<script lang="ts">
  import type { Snippet } from "svelte";

  import { createWorkspaceScroll } from "./workspace-scroll.svelte.js";

  type Layout =
    | { topbar: Snippet; preview?: never; dir?: never }
    | { topbar?: never; preview: boolean; dir: "ltr" | "rtl" };

  let {
    scroll = createWorkspaceScroll(),
    contentRef = $bindable(null),
    topbar,
    status,
    children,
    participant = false,
    noDesktopTopbar = false,
    preview = false,
    dir,
  }: Layout & {
    scroll?: ReturnType<typeof createWorkspaceScroll>;
    contentRef?: HTMLElement | null;
    status?: Snippet;
    children: Snippet;
    participant?: boolean;
    noDesktopTopbar?: boolean;
  } = $props();

  let headerHeight = $state(0);
  const scrollMotion = `
    motion-safe:transition-[margin-top] motion-safe:duration-200 motion-safe:ease-out
    group-data-restoring/scroll-pane:transition-none
    group-has-[[data-workspace-sticky]_:focus-visible]/scroll-pane:transition-none
  `;
  const headerMotion = `${scrollMotion}
    mt-[calc(-1*var(--header-away,0)*(var(--header-height,0px)+var(--sticky-rows-height,0px)))]
  `;
  const contentMotion = `${scrollMotion}
    mt-[calc(var(--header-away,0)*var(--sticky-rows-height,0px))]
  `;
  const contentFrame = `
    rounded-2xl border border-sky-lighter
    bg-(--app-shell-content-background,var(--sky-off-white))
    max-md:rounded-b-none max-md:border-b-0
  `;
</script>

<div
  data-scroll-pane
  data-header-hidden={scroll.hideHeader ? "" : undefined}
  data-restoring={scroll.restoring ? "" : undefined}
  class={[
    `
      group/scroll-pane flex flex-col overflow-clip
      data-header-hidden:not-has-data-keep-header-visible:not-has-[[data-workspace-sticky]_:is(:focus-visible,[aria-expanded=true],[aria-busy=true])]:[--header-away:1]
    `,
    topbar ? "min-w-0 flex-1" : "h-(--viewport-height)",
    participant && "@container/participant-shell",
    noDesktopTopbar && "md:pt-4",
  ]}
>
  {#if topbar}
    <div
      bind:offsetHeight={headerHeight}
      data-workspace-sticky
      style:--header-height={`${headerHeight}px`}
      class={["@container/workspace-header shrink-0", headerMotion]}
    >
      {@render topbar()}
    </div>
  {/if}
  {@render status?.()}
  <main
    bind:this={contentRef}
    id="main-content"
    tabindex="-1"
    {dir}
    inert={preview}
    data-scrolling-away={scroll.hideAction ? "" : undefined}
    onscroll={(event) => {
      scroll.update({ pane: event.currentTarget, headerHeight });
    }}
    class={[
      `
        group/workspace relative min-h-0 flex-1
        max-md:[--workspace-action-bottom:calc(15px+env(safe-area-inset-bottom,0px))]
        max-md:has-data-workspace-floating-action:scroll-pb-(--sticky-bottom)
        max-md:has-data-workspace-floating-action:pb-(--sticky-bottom)
        max-md:has-data-workspace-floating-action:[--sticky-bottom:calc(var(--workspace-action-height,56px)+8px+var(--workspace-action-bottom))]
      `,
      preview ? "overflow-hidden" : "overflow-auto",
      topbar
        ? ["overscroll-contain", !participant && contentFrame]
        : [
            `
              bg-sky-off-white text-ink-dark
              any-pointer-coarse:overscroll-y-contain
            `,
            headerMotion,
          ],
    ]}
  >
    {#if participant}
      <div
        class={[
          `
            grid min-h-[calc(100%+var(--analysis-scroll-offset,0px))]
            grid-cols-1
            md:px-6 md:pb-6
          `,
          contentMotion,
        ]}
      >
        <div class={["mx-auto w-full max-w-[960px]", contentFrame]}>
          {@render children()}
        </div>
      </div>
    {:else}
      <div class={["flow-root min-h-full", contentMotion]}>
        {@render children()}
      </div>
    {/if}
  </main>
</div>
