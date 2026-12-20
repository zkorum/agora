import { MediaQuery } from "svelte/reactivity";

import { desktopMediaQueries } from "./responsive.js";

const desktop = new MediaQuery(`${desktopMediaQueries.md} and (pointer: fine)`);

/** Pass the anchor for user-provided links, which can lead back into the app. */
export function newTabTarget(
  destination?: Pick<URL, "origin">,
): "_blank" | undefined {
  if (typeof window === "undefined") return undefined;
  // A destination that disallows framing cannot replace an embedded activity.
  if (window.self !== window.top) return "_blank";
  if (destination?.origin === location.origin) return undefined;
  return desktop.current ? "_blank" : undefined;
}

/** Server-rendered profiles supply the request origin; credit dialogs open in the browser. */
export function websiteLinkTarget(
  link: string | { href: string; origin: string },
): "_blank" | undefined {
  if (typeof link === "string" && typeof window === "undefined")
    return "_blank";
  const { href, origin } =
    typeof link === "string" ? { href: link, origin: location.origin } : link;
  return new URL(href).origin === origin ? undefined : "_blank";
}
