/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
export const managedImageVariants = [
    "logo-v1",
    "cover-800-v1",
    "cover-1600-v1",
] as const;

export type ManagedImageVariant = (typeof managedImageVariants)[number];

export function managedImageObjectKey(assetSlugId: string): string {
    return `managed-images/${assetSlugId}.webp`;
}

export function managedImageVariantKey({
    assetSlugId,
    variant,
}: {
    assetSlugId: string;
    variant: ManagedImageVariant;
}): string {
    return `managed-images/${assetSlugId}/${variant}.webp`;
}
