import { tick } from "svelte";

import { portTop, scrollPort } from "./polis-analysis/scroll-port.js";

export async function focusAnalysisSection({
  headingId,
  navigationId,
  revealSection = false,
}: {
  headingId: string;
  navigationId: string;
  revealSection?: boolean;
}) {
  await tick();
  const heading = document.getElementById(headingId);
  const nav = document.getElementById(navigationId);
  if (!heading || !nav) return;
  heading.focus({ preventScroll: true });
  const port = scrollPort(nav);
  const top = portTop(port);
  const bottom = top + port.clientHeight;
  const offset = parseFloat(getComputedStyle(nav).scrollMarginTop) || 0;
  const visibleTop = top + offset;
  // A short action section should reveal its controls as well as its heading.
  const target = revealSection
    ? (heading.closest("section") ?? heading)
    : heading;
  const bounds = target.getBoundingClientRect();

  // Reveal the navigation above the heading when both fit. In a short
  // viewport, prioritize the focused heading (its start if it cannot fit).
  const revealNav = Math.min(0, nav.getBoundingClientRect().top - visibleTop);
  const revealHeading = Math.min(
    bounds.bottom - bottom,
    bounds.top - visibleTop,
  );
  const delta = Math.max(revealNav, revealHeading);
  if (delta !== 0) port.scrollTop += delta;
}
