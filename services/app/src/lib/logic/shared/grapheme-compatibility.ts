// Firefox 91–124 lack the segmenter used by shared rich-text validation.
export async function initializeGraphemeSegmentation(): Promise<void> {
  if (typeof Intl.Segmenter === "undefined")
    await import("@formatjs/intl-segmenter/polyfill.js");
}
