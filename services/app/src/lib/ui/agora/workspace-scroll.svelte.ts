import { createScrollVisibility } from "$logic/shared/scroll-visibility.svelte.js";

export function createWorkspaceScroll() {
  const header = createScrollVisibility({ threshold: 250, hideDistance: 100 });
  let atEnd = $state(false);
  let restoreTarget = $state<number>();

  function update({
    pane,
    headerHeight = 0,
  }: {
    pane: HTMLElement;
    headerHeight?: number;
  }) {
    const top = Math.max(0, pane.scrollTop);
    const remaining = pane.scrollHeight - pane.clientHeight - top;
    atEnd = remaining <= 1;
    const clampedAtEnd =
      atEnd && restoreTarget !== undefined && top < restoreTarget;
    if (top === restoreTarget || clampedAtEnd) return;
    restoreTarget = undefined;
    const wouldClampScroll = !header.hidden && remaining <= headerHeight + 1;
    if (wouldClampScroll) header.reveal(top);
    else header.update(top);
  }

  return {
    update,
    restore(top: number) {
      restoreTarget = top;
      header.reveal(top);
    },
    get restoring() {
      return restoreTarget !== undefined;
    },
    get hideHeader() {
      return header.hidden;
    },
    get hideAction() {
      return header.hidden && !atEnd;
    },
  };
}
