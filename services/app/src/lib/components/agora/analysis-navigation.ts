import { createContext } from "svelte";

import { portTop, scrollPort } from "./polis-analysis/scroll-port.js";

export function conversationTabsTop(pane: HTMLElement) {
  const start = pane.querySelector("[data-conversation-tabs-start]");
  if (!start) return;
  return pane.scrollTop + start.getBoundingClientRect().top - portTop(pane);
}

export function createAnalysisNavigation(getReader: () => string | undefined) {
  const positions = new Map<string, number>();
  const visits = new Map<string, { selection: URLSearchParams; top: number }>();
  let reader: string | undefined;

  function checkReader() {
    const next = getReader();
    if (reader === next) return;
    reader = next;
    positions.clear();
    visits.clear();
  }

  return {
    get positions() {
      checkReader();
      return positions;
    },
    rememberVisit({ url, top }: { url: URL; top: number }) {
      checkReader();
      // Only carry report controls across visits, never a dialog or link origin.
      const selection = new URLSearchParams();
      for (const key of ["view", "checkpoint", "groupCount"]) {
        const value = url.searchParams.get(key);
        if (value !== null) selection.set(key, value);
      }
      visits.set(url.pathname, { selection, top });
    },
    restoreVisit(destination: URL) {
      checkReader();
      const visit = visits.get(destination.pathname);
      if (!visit) return;
      for (const [key, value] of visit.selection)
        destination.searchParams.set(key, value);
      return visit.top;
    },
    switchParticipantTab({
      pane,
      url,
    }: {
      pane: HTMLElement;
      url: { pathname: string; searchParams: Pick<URLSearchParams, "get"> };
    }) {
      checkReader();
      const barTop = conversationTabsTop(pane);
      if (barTop === undefined) return;
      const saved =
        url.searchParams.get("tab") === "analysis"
          ? visits.get(url.pathname)?.top
          : undefined;
      // Only a position inside the report is specific to Analysis. Above
      // the bar both tabs share the same header, including its scroll offset.
      if (saved !== undefined && saved > barTop) pane.scrollTop = saved;
      else if (pane.scrollTop > barTop) pane.scrollTop = barTop;
      pane
        .querySelector<HTMLElement>(
          '[data-conversation-tabs] [aria-current="page"]',
        )
        ?.focus({ preventScroll: true });
    },
  };
}

export const [
  getAnalysisNavigation,
  provideAnalysisNavigation,
  hasAnalysisNavigation,
] = createContext<ReturnType<typeof createAnalysisNavigation>>();

export function revealAnalysisTabs(nav: HTMLElement) {
  const port = scrollPort(nav);
  // A sticky action bar moves with the reader. Measure its in-flow container.
  const start = nav.closest("[data-analysis-start]") ?? nav;
  const offset = parseFloat(getComputedStyle(nav).scrollMarginTop) || 0;
  const top =
    port.scrollTop + start.getBoundingClientRect().top - portTop(port) - offset;
  port.scrollTo({ top, behavior: "instant" });
}
