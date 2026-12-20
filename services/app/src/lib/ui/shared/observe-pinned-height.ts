import type { Attachment } from "svelte/attachments";

/** Keep controls in the document flow when pinning would cover too much of the pane. */
export function observePinnedHeight(
  report: (height: number) => void,
): Attachment<HTMLElement> {
  return (bar) => {
    // Components also appear in practice dialogs and standalone stories.
    const pane = bar.closest<HTMLElement>("main, [data-dialog-scroll-body]");
    const clearance = bar.querySelector<HTMLElement>(
      ":scope > [data-pin-clearance]",
    );
    const measure = () => {
      const height = bar.offsetHeight;
      const available =
        (pane?.clientHeight ?? document.documentElement.clientHeight) -
        (clearance?.offsetHeight ?? 0);
      report(height * 3 <= available ? height : 0);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(bar, { box: "border-box" });
    if (clearance) observer.observe(clearance);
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
