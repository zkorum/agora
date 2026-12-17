import type { Attachment } from "svelte/attachments";

/** Keep object URLs out of storage, links and shared project snapshots. */
export function fileImagePreview(file: File): Attachment<HTMLImageElement> {
  return (image) => {
    const url = URL.createObjectURL(file);
    image.src = url;
    return () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  };
}
