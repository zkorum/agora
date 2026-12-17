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
}: {
    origin: string;
    assetSlugId: string;
}) {
    return new URL(`/api/v1/media/images/${assetSlugId}`, origin).href;
}

export function resolveOrganizationLogoUrl({
    logoSlugId,
    mediaOrigin,
    ...legacy
}: ImagePathToUrlProps & { logoSlugId: string | null; mediaOrigin: string }) {
    return logoSlugId
        ? managedMediaUrl({ origin: mediaOrigin, assetSlugId: logoSlugId })
        : resolvePublicImageUrl(legacy);
}
