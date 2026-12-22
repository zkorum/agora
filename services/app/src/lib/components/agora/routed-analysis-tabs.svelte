<script lang="ts" generics="Section extends string">
  import { onDestroy, tick } from "svelte";
  import { SvelteURL } from "svelte/reactivity";

  import { beforeNavigate, goto, snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import AnalysisSectionNavigation from "$ui/agora/analysis-section-navigation.svelte";

  import {
    createAnalysisNavigation,
    getAnalysisNavigation,
    hasAnalysisNavigation,
    revealAnalysisTabs,
  } from "./analysis-navigation.js";
  import { scrollPort } from "./polis-analysis/scroll-port.js";

  let {
    id,
    sections,
    value,
    defaultView,
  }: {
    id: string;
    sections: readonly { value: Section; label: string }[];
    value: NoInfer<Section>;
    defaultView: NoInfer<Section>;
  } = $props();

  const navigation = hasAnalysisNavigation()
    ? getAnalysisNavigation()
    : createAnalysisNavigation(() => undefined);

  function currentTab() {
    return document
      .getElementById(id)
      ?.querySelector<HTMLButtonElement>('button[aria-current="page"]');
  }

  let pendingRestore: AbortController | undefined;

  function cancelRestore() {
    pendingRestore?.abort();
    pendingRestore = undefined;
  }

  beforeNavigate(cancelRestore);
  onDestroy(cancelRestore);

  function restoreReading({
    top,
    focusedView,
  }: {
    top: number;
    focusedView: Section | undefined;
  }) {
    cancelRestore();
    const nav = document.getElementById(id);
    if (!nav) return;
    const port = scrollPort(nav);
    const report = nav.closest("[data-analysis-start]");
    const initialHeight = port.scrollHeight;
    const ready = () =>
      top <= port.scrollHeight - port.clientHeight &&
      (focusedView === undefined || focusedView === value);
    const restore = () => {
      port.scrollTo({ top, behavior: "instant" });
      if (focusedView !== undefined && document.activeElement === document.body)
        currentTab()?.focus({ preventScroll: true });
    };
    if (!report || ready()) {
      restore();
      return;
    }

    pendingRestore = new AbortController();
    const { signal } = pendingRestore;
    const observer = new ResizeObserver(() => {
      if (!ready() && port.scrollHeight - initialHeight < port.clientHeight)
        return;
      cancelRestore();
      restore();
    });
    observer.observe(report);
    signal.addEventListener("abort", () => {
      observer.disconnect();
    });
    for (const event of ["wheel", "touchstart", "pointerdown", "keydown"])
      window.addEventListener(event, cancelRestore, { capture: true, signal });
  }

  snapshot({
    id: "analysis-tab-scroll-and-focus",
    capture: () => {
      const nav = document.getElementById(id);
      return {
        top: nav ? scrollPort(nav).scrollTop : 0,
        focusedView:
          currentTab() === document.activeElement ? value : undefined,
      };
    },
    restore: restoreReading,
  });

  export function reveal(next: Section) {
    return select({ next, jumpToTabs: true });
  }

  async function select({
    next,
    jumpToTabs = false,
  }: {
    next: Section;
    jumpToTabs?: boolean;
  }) {
    const nav = document.getElementById(id);
    if (!nav) return;
    const url = new SvelteURL(page.url.href);
    const port = scrollPort(nav);
    const sameTab = next === value;
    if (!sameTab) {
      navigation.section({ url, view: value }).top = port.scrollTop;
      // Checkpoint links can have a different implicit view.
      url.searchParams.set("view", next);
      await goto(url, { state: page.state, reset: false, replace: true });
      await tick();
      if (page.url.href !== url.href || !nav.isConnected) return;
    }

    currentTab()?.focus({ preventScroll: true });
    const top = navigation.section({ url, view: next }).top;
    if (sameTab || next === defaultView || jumpToTabs || top === undefined) {
      revealAnalysisTabs(nav);
    } else {
      port.scrollTo({ top, behavior: "instant" });
    }
  }
</script>

<AnalysisSectionNavigation
  {id}
  {sections}
  {value}
  onselect={(next: Section) => void select({ next })}
/>
