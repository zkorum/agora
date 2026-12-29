import type { Attachment } from "svelte/attachments";

export function logoCrossOrigin(source: string) {
  const origin: unknown = import.meta.env.VITE_API_ORIGIN;
  const api = typeof origin === "string" ? origin : "http://127.0.0.1:8084";
  return source.startsWith(`${api.replace(/\/$/, "")}/api/v1/media/images/`)
    ? "anonymous"
    : undefined;
}

function visibleBounds(image: HTMLImageElement) {
  if (!image.crossOrigin && new URL(image.src).origin !== location.origin)
    return;
  const scale = Math.min(
    1,
    256 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  const { width, height } = canvas;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  let pixels: ImageData;
  try {
    pixels = context.getImageData(0, 0, width, height);
  } catch {
    return;
  }
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!pixels.data[(y * width + x) * 4 + 3]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  if (
    left >= right ||
    top >= bottom ||
    (right - left === width && bottom - top === height)
  )
    return;
  const x = image.naturalWidth / width;
  const y = image.naturalHeight / height;
  return {
    context,
    left: left * x,
    top: top * y,
    width: (right - left) * x,
    height: (bottom - top) * y,
  };
}

export const fitOrganizationLogo: Attachment<HTMLImageElement> = (image) => {
  const frame = image.parentElement;
  if (!frame) return;
  let disposed = false;
  let preview: string | undefined;

  const fit = () => {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) return;
    const bounds = visibleBounds(image);
    const ratio = bounds ? bounds.width / bounds.height : width / height;
    frame.style.setProperty("--logo-ratio", String(ratio));
    if (!bounds) return;
    const { context, left, top } = bounds;
    const { canvas } = context;
    const scale = Math.min(1, 512 / Math.max(bounds.width, bounds.height));
    canvas.width = Math.max(1, Math.round(bounds.width * scale));
    canvas.height = Math.max(1, Math.round(bounds.height * scale));
    context.drawImage(
      image,
      left,
      top,
      bounds.width,
      bounds.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    canvas.toBlob((blob) => {
      if (!blob || disposed) return;
      preview = URL.createObjectURL(blob);
      image.src = preview;
    });
  };

  if (image.complete && image.naturalWidth) fit();
  else image.addEventListener("load", fit, { once: true });
  return () => {
    disposed = true;
    image.removeEventListener("load", fit);
    frame.style.removeProperty("--logo-ratio");
    if (preview) URL.revokeObjectURL(preview);
  };
};
