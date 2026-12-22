import type { Attachment } from "svelte/attachments";

export function organizationImageFallback(
  onFailure: () => void,
): Attachment<HTMLImageElement> {
  return (image) => {
    // A server-rendered image can fail before hydration registers the listener.
    if (
      image.complete &&
      image.naturalWidth === 0 &&
      image.hasAttribute("src")
    ) {
      onFailure();
      return;
    }
    image.addEventListener("error", onFailure);
    return () => {
      image.removeEventListener("error", onFailure);
    };
  };
}
