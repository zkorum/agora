interface ImagePathToUrlProps {
    imagePath: string | null;
    isFullImagePath: boolean;
    baseImageServiceUrl: string;
}

export function imagePathToUrl({
    imagePath,
    isFullImagePath,
    baseImageServiceUrl,
}: ImagePathToUrlProps): string | undefined {
    if (imagePath === null || imagePath.trim() === "") {
        return undefined;
    }

    return isFullImagePath ? imagePath : `${baseImageServiceUrl}${imagePath}`;
}

export function parsePublicImageUrl(
    value: string | undefined,
): URL | undefined {
    if (value === undefined) return undefined;
    const url = URL.parse(value);
    return url !== null &&
        (url.protocol === "https:" || url.protocol === "http:") &&
        url.username === "" &&
        url.password === ""
        ? url
        : undefined;
}

export function resolvePublicImageUrl(
    image: ImagePathToUrlProps,
): string | undefined {
    return parsePublicImageUrl(imagePathToUrl(image))?.href;
}

export function managedMediaUrl({
    origin,
    assetSlugId,
    variant,
}: {
    origin: string;
    assetSlugId: string;
    variant?: "logo-v1";
}) {
    const url = new URL(`/api/v1/media/images/${assetSlugId}`, origin).href;
    return variant ? `${url}/${variant}` : url;
}

export function resolveOrganizationLogoUrl({
    logoSlugId,
    mediaOrigin,
    variant,
    ...legacy
}: ImagePathToUrlProps & {
    logoSlugId: string | null;
    mediaOrigin: string;
    variant?: "logo-v1";
}) {
    if (!logoSlugId) return resolvePublicImageUrl(legacy);
    return managedMediaUrl({
        origin: mediaOrigin,
        assetSlugId: logoSlugId,
        variant,
    });
}
