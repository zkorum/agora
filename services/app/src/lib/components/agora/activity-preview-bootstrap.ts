import { flushSync, mount } from "svelte";

import { isLocale, overwriteGetLocale } from "#lib/paraglide/runtime.js";
import { initializeGraphemeSegmentation } from "$logic/shared/grapheme-compatibility.js";

import type {
  ActivityPreviewRoot,
  ActivityPreviewSession,
} from "./activity-preview-frame.js";

// Vite gives this lazy entry a build-specific URL. Loading that URL as a
// module script in the child gives Svelte, Bits UI and portals its own realm.
export const bootstrapUrl = import.meta.url;

async function prepare(target: ActivityPreviewRoot) {
  const locale = document.documentElement.lang;
  if (!isLocale(locale)) throw new Error("Unsupported preview locale");

  // Use the localized shell's language without updating cross-frame preferences.
  overwriteGetLocale(() => locale);
  await initializeGraphemeSegmentation();
  const { default: Preview } =
    await import("./activity-preview-content.svelte");
  return (session: ActivityPreviewSession) => {
    target.replaceChildren();
    mount(Preview, { target, props: session });
    // Include initial effects and attachments in the mount result.
    flushSync();
  };
}

const target = document.querySelector<ActivityPreviewRoot>(
  "#activity-preview-root",
);
target?.connectPreview?.(prepare(target));
