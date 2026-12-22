import { createContext } from "svelte";
import type { Attachment } from "svelte/attachments";

import type { WorkspacePageIdentity } from "$ui/agora/view-types.js";

export interface WorkspaceHeading extends WorkspacePageIdentity {
  parentTitle?: string;
  parentHref?: string;
  embeddedActivityHref?: string;
}

const [getWorkspaceTitleObserver, setWorkspaceTitleObserver] =
  createContext<(page: WorkspaceHeading) => Attachment<HTMLElement>>();

export { getWorkspaceTitleObserver };

export function provideEmbeddedActivityHref(setHref: (href?: string) => void) {
  setWorkspaceTitleObserver((identity) => () => {
    setHref(identity.embeddedActivityHref);
    return () => {
      setHref();
    };
  });
}

export function provideWorkspaceTitleObserver({
  getPane,
  onChange,
  onHeading,
}: {
  getPane: () => HTMLElement | null;
  onChange: (page: WorkspacePageIdentity | undefined) => void;
  onHeading?: (heading: WorkspaceHeading | undefined) => void;
}) {
  let active: (() => void) | undefined;
  return setWorkspaceTitleObserver((identity) => (region) => {
    const pane = getPane();
    if (!pane) return;

    const update = () => {
      if (active !== update) return;
      const top = pane.getBoundingClientRect().top + pane.clientTop;
      onChange(
        region.getBoundingClientRect().bottom < top ? identity : undefined,
      );
    };

    active = update;
    onHeading?.(identity);
    const observer =
      typeof IntersectionObserver === "undefined"
        ? undefined
        : new IntersectionObserver(update, { root: pane });
    observer?.observe(region);
    // A scroll jump can take the heading from below to above the pane
    // without changing its intersection state.
    let previousTop = pane.scrollTop;
    const checkJump = () => {
      const top = pane.scrollTop;
      const distance = Math.abs(top - previousTop);
      previousTop = top;
      if (distance >= pane.clientHeight) update();
    };
    const onScroll = observer ? checkJump : update;
    // A responsive layout change can make the same jump without scrolling.
    window.addEventListener("resize", update);
    pane.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      pane.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      window.removeEventListener("resize", update);
      if (active === update) {
        active = undefined;
        onHeading?.(undefined);
        onChange(undefined);
      }
    };
  });
}
