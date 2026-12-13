<script lang="ts" generics="Section extends string">
  import { tick } from "svelte";
  import { SvelteURL } from "svelte/reactivity";

  import { goto, snapshot } from "$app/navigation";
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

  // The URL restores the section, but traversing history remounts its button.
  snapshot({
    id: "analysis-tab-focus",
    capture: () => currentTab() === document.activeElement,
    restore: (focused) => {
      if (focused && document.activeElement === document.body)
        currentTab()?.focus({ preventScroll: true });
    },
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
      navigation.positions.set(`${url.pathname}:${value}`, port.scrollTop);
      // Checkpoint links can have a different implicit view.
      url.searchParams.set("view", next);
      await goto(url, { state: page.state, reset: false, replace: true });
      await tick();
      if (page.url.href !== url.href || !nav.isConnected) return;
    }

    currentTab()?.focus({ preventScroll: true });
    const top = navigation.positions.get(`${url.pathname}:${next}`);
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
