import type { Attachment } from "svelte/attachments";

/** Keep a bar in the document flow when pinning it would cover too much of the pane. */
export function observePinnedHeight(
  report: (height: number) => void,
): Attachment<HTMLElement> {
  return (bar) => {
    // Components also appear in practice dialogs and standalone stories.
    const pane = bar.closest<HTMLElement>("main, [data-dialog-scroll-body]");
    const measure = () => {
      const height = bar.offsetHeight;
      const available =
        pane?.clientHeight ?? document.documentElement.clientHeight;
      report(height * 3 <= available ? height : 0);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(bar, { box: "border-box" });
    if (pane) observer.observe(pane);
    else window.addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      if (!pane) window.removeEventListener("resize", measure);
      report(0);
    };
  };
}
