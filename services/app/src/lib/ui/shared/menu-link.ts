// Bits selects on click and synthesizes a plain click on Enter. Let the
// browser open modified links without dismissing the menu or its parent.
export function preserveModifiedLink(event: MouseEvent | KeyboardEvent) {
  if (event instanceof KeyboardEvent && event.key !== "Enter") return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    event.stopPropagation();
}
