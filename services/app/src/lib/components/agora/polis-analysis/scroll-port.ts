/** The workspace scrolls its main panel, not the window. Standalone reports can use either. */
export function scrollPort(element: HTMLElement): HTMLElement {
  for (
    let parent = element.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return document.scrollingElement instanceof HTMLElement
    ? document.scrollingElement
    : document.documentElement;
}

export function portTop(port: HTMLElement) {
  return port === document.scrollingElement
    ? 0
    : Math.max(0, port.getBoundingClientRect().top + port.clientTop);
}
