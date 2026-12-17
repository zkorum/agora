/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";

export const emailSiteOrigin = z.url().refine((value) => {
    const url = URL.parse(value);
    if (!url) return false;
    return (
        (value === url.origin || value === `${url.origin}/`) &&
        (url.protocol === "https:" ||
            (url.protocol === "http:" &&
                (url.hostname === "localhost" || url.hostname === "127.0.0.1")))
    );
}, "Expected an HTTPS origin or a local development origin");

export const historicalEmailSiteOrigin = emailSiteOrigin.refine(
    (value) => value.startsWith("https://"),
    "Expected an HTTPS origin",
);

export interface EmailSites {
    siteBaseUrl: string;
    managementSiteBaseUrl?: string;
    previousSiteBaseUrl?: string;
}

// Every review has at least one frozen conversation URL, even when delivery
// filters all the links out of the participant copy. Never put action tokens
// on a host taken from an unchecked snapshot or a request header.
export function reviewedEmailOrigin({
    sites,
    urls,
    projectUrl,
}: {
    sites: EmailSites;
    urls: readonly (string | null)[];
    projectUrl?: string;
}): string | undefined {
    const first = urls.at(0);
    if (!first) return undefined;
    const origin = URL.parse(first)?.origin;
    if (
        !origin ||
        ![
            sites.siteBaseUrl,
            sites.managementSiteBaseUrl,
            sites.previousSiteBaseUrl,
        ].some((base) => base && URL.parse(base)?.origin === origin)
    )
        return undefined;
    const sameOrigin = (value: string | null) => {
        const url = value && URL.parse(value);
        return url && !url.username && !url.password && url.origin === origin;
    };
    if (!urls.every(sameOrigin) || (projectUrl && !sameOrigin(projectUrl)))
        return undefined;
    return origin;
}
