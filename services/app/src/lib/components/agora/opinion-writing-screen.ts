import { tick } from "svelte";

export function rememberWritingPosition(trigger: HTMLElement) {
  const body = trigger.closest("[data-dialog-scroll-body]");
  const scrollTop = body?.scrollTop ?? 0;
  // Keyboard activation can blur the editor before ProseMirror receives
  // selectionchange. Capture that last movement, including backwards ranges.
  const selection = document.getSelection();
  const editor = body?.querySelector('[contenteditable="true"]');
  const range =
    selection &&
    editor?.contains(selection.anchorNode) &&
    editor.contains(selection.focusNode)
      ? {
          anchor: selection.anchorNode,
          start: selection.anchorOffset,
          focus: selection.focusNode,
          end: selection.focusOffset,
        }
      : undefined;

  return async (focusEditor: () => void) => {
    await tick();
    if (!trigger.isConnected) return;
    focusEditor();
    if (range?.anchor?.isConnected && range.focus?.isConnected)
      selection?.setBaseAndExtent(
        range.anchor,
        range.start,
        range.focus,
        range.end,
      );
    body?.scrollTo(0, scrollTop);
  };
}
