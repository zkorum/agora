import sharp from "sharp";
import type { ManagedImageVariant } from "@/shared-backend/managedImageStorage.js";

export type ImagePurpose = "logo" | "cover";
export interface DisplayImage {
    variant: ManagedImageVariant;
    buffer: Buffer;
}

async function logoCrop({
    image,
    width,
    height,
    hasAlpha,
}: {
    image: ReturnType<typeof sharp>;
    width: number;
    height: number;
    hasAlpha: boolean;
}) {
    if (Math.min(width, height) < 3) return;
    const { info } = await image
        .clone()
        .trim({
            background: hasAlpha ? "transparent" : "white",
            threshold: hasAlpha ? 1 : 12,
            lineArt: true,
            margin: hasAlpha ? 0 : Math.ceil(Math.min(width, height) * 0.025),
        })
        .raw()
        .toBuffer({ resolveWithObject: true });
    if (info.width === width && info.height === height) return;
    const left = -(info.trimOffsetLeft ?? 0);
    const top = -(info.trimOffsetTop ?? 0);
    if (!hasAlpha) {
        const horizontal = Math.min(left, width - left - info.width);
        const vertical = Math.min(top, height - top - info.height);
        if (horizontal < width * 0.1 || vertical < height * 0.1) return;
    }
    return { left, top, width: info.width, height: info.height };
}

export async function renderManagedImageVariants({
    master,
    purpose,
}: {
    master: Buffer;
    purpose: ImagePurpose;
}): Promise<DisplayImage[]> {
    const image = sharp(master, { limitInputPixels: 2400 * 2400 });
    const { width, height, hasAlpha } = await image.metadata();
    if (purpose === "logo") {
        const crop = await logoCrop({ image, width, height, hasAlpha });
        if (!crop && Math.max(width, height) <= 512) return [];
        if (crop) image.extract(crop);
        const buffer = await image
            .resize({
                width: 512,
                height: 512,
                fit: "inside",
                withoutEnlargement: true,
            })
            .webp({ quality: 90 })
            .toBuffer();
        return [{ variant: "logo-v1", buffer }];
    }
    const variants: DisplayImage[] = [];
    for (const target of [800, 1600] as const) {
        if (width <= target) continue;
        const buffer = await image
            .clone()
            .resize({ width: target })
            .webp()
            .toBuffer();
        if (buffer.length < master.length)
            variants.push({
                variant: target === 800 ? "cover-800-v1" : "cover-1600-v1",
                buffer,
            });
    }
    return variants;
}
