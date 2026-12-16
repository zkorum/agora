import { createContext } from "svelte";
import { prefersReducedMotion } from "svelte/motion";

import { portTop, scrollPort } from "./polis-analysis/scroll-port.js";

export function conversationTabsTop(pane: HTMLElement) {
  const start = pane.querySelector("[data-conversation-tabs-start]");
  if (!start) return;
  return pane.scrollTop + start.getBoundingClientRect().top - portTop(pane);
}

export function revealParticipantAnalysis(pane: HTMLElement) {
  const top = conversationTabsTop(pane);
  if (top === undefined) return;
  pane.scrollTo({
    top,
    behavior: prefersReducedMotion.current ? "instant" : "smooth",
  });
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
      alignAnalysis,
    }: {
      pane: HTMLElement;
      url: { pathname: string; searchParams: Pick<URLSearchParams, "get"> };
      alignAnalysis: boolean;
    }) {
      checkReader();
      const analysis = url.searchParams.get("tab") === "analysis";
      if (analysis && alignAnalysis) revealParticipantAnalysis(pane);
      else {
        const barTop = conversationTabsTop(pane);
        if (barTop === undefined) return;
        const saved = analysis ? visits.get(url.pathname)?.top : undefined;
        if (saved !== undefined && saved > barTop) pane.scrollTop = saved;
        else if (pane.scrollTop > barTop) pane.scrollTop = barTop;
      }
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
