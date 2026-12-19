import { createContext } from "svelte";
import { prefersReducedMotion } from "svelte/motion";

import { page } from "$app/state";

import { createAnalysisListReading } from "./analysis-list-reading.svelte.js";
import { portTop, scrollPort } from "./polis-analysis/scroll-port.js";

interface SectionReading {
  top?: number;
  list?: ReturnType<typeof createAnalysisListReading>;
}

interface AnalysisLocation {
  pathname: string;
  searchParams: Pick<URLSearchParams, "get">;
}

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
  const sections = new Map<string, SectionReading>();
  const visits = new Map<string, { selection: URLSearchParams; top: number }>();
  let reader: string | undefined;

  function checkReader() {
    const next = getReader();
    if (reader === next) return;
    reader = next;
    sections.clear();
    visits.clear();
  }

  return {
    section({ url, view }: { url: AnalysisLocation; view: string }) {
      checkReader();
      const key = JSON.stringify([
        url.pathname,
        view,
        url.searchParams.get("checkpoint"),
        url.searchParams.get("groupCount"),
      ]);
      let reading = sections.get(key);
      if (!reading) {
        reading = {};
        sections.set(key, reading);
      }
      return reading;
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
      url: AnalysisLocation;
      alignAnalysis: boolean;
    }) {
      checkReader();
      const barTop = conversationTabsTop(pane);
      if (barTop === undefined) return;
      const analysis = url.searchParams.get("tab") === "analysis";
      const saved = analysis ? visits.get(url.pathname)?.top : undefined;
      // Never animate back through the space left by the previous tab.
      if (saved !== undefined && saved > barTop) pane.scrollTop = saved;
      else if (pane.scrollTop > barTop) pane.scrollTop = barTop;
      else if (analysis && alignAnalysis) revealParticipantAnalysis(pane);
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

export const [
  getRoutedAnalysisSection,
  provideRoutedAnalysisSection,
  hasRoutedAnalysisSection,
] = createContext<() => string>();

// Previews may inherit workspace navigation, but only published reports
// provide a routed section. Summary cards stay independent of detail lists.
export function analysisListReading() {
  const local = createAnalysisListReading();
  if (!hasRoutedAnalysisSection() || !hasAnalysisNavigation())
    return () => local;
  const navigation = getAnalysisNavigation();
  const getView = getRoutedAnalysisSection();
  return (compact: boolean) => {
    if (compact) return local;
    const section = navigation.section({ url: page.url, view: getView() });
    return (section.list ??= createAnalysisListReading());
  };
}

export function revealAnalysisTabs(nav: HTMLElement) {
  const port = scrollPort(nav);
  // A sticky action bar moves with the reader. Measure its in-flow container.
  const start = nav.closest("[data-analysis-start]") ?? nav;
  const offset = parseFloat(getComputedStyle(nav).scrollMarginTop) || 0;
  const top =
    port.scrollTop + start.getBoundingClientRect().top - portTop(port) - offset;
  port.scrollTo({ top, behavior: "instant" });
}
