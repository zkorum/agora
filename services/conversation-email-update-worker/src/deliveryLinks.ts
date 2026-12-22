import {
    reviewedEmailOrigin,
    type EmailSites,
} from "@/shared-backend/email/linkOrigin.js";
import type { EmailBranding } from "@/shared/branding/emailBranding.js";
import {
    conversationLinkSlugIdSchema,
    publicProjectSlugSchema,
} from "@/shared/types/project-links.js";

export interface DeliveryLinkRow {
    conversationId: number;
    title: string;
    slugId: string;
    conversationUrlSnapshot: string | null;
    listed: "listed" | "unlisted";
    publicSlug: string | null;
    projectSlugId?: string;
    autoProvisionedForOrganizationId: number | null;
    includeLink?: boolean;
}

export interface AuthorizedConversation {
    conversationId: number;
    title: string;
    url: string;
    includeLink?: boolean;
}

function hasConversations(
    rows: AuthorizedConversation[],
): rows is [AuthorizedConversation, ...AuthorizedConversation[]] {
    return rows.length > 0;
}

export function buildConversationLinkUrl({
    baseUrl,
    conversationSlugId,
    route,
    segment = "conversation",
}: {
    baseUrl: URL;
    conversationSlugId: string;
    segment?: "activity" | "conversation";
    route: { kind: "project"; projectSlug: string } | { kind: "conversation" };
}): string {
    const encodedConversationSlugId = encodeURIComponent(conversationSlugId);
    const path =
        route.kind === "project"
            ? `/project/${encodeURIComponent(route.projectSlug)}/${segment}/${encodedConversationSlugId}/`
            : `/${segment}/${encodedConversationSlugId}/`;
    return new URL(path, baseUrl).toString();
}

// Validate the original URLs before applying any disclosure fallback. A
// reviewed host alone is not authority to link to arbitrary routes on it.
export function resolveDeliveryLinks({
    rows,
    sites,
    branding,
    templateVersion,
}: {
    rows: readonly DeliveryLinkRow[];
    sites: EmailSites;
    branding: EmailBranding | undefined;
    templateVersion: string | null;
}) {
    const first = rows.at(0);
    if (!first) return undefined;
    const origin = reviewedEmailOrigin({
        sites,
        urls: rows.map(({ conversationUrlSnapshot }) =>
            templateVersion === null
                ? (conversationUrlSnapshot ?? sites.siteBaseUrl)
                : conversationUrlSnapshot,
        ),
        projectUrl: branding?.projectUrl,
    });
    if (!origin) return undefined;
    const baseUrl = new URL(origin);
    const segment =
        first.conversationUrlSnapshot?.split("/").at(-3) === "activity"
            ? "activity"
            : "conversation";
    const currentSlug =
        segment === "activity" || first.listed === "listed"
            ? first.publicSlug
            : null;
    const permanentAddress =
        segment === "activity" && first.projectSlugId
            ? `p_${first.projectSlugId}`
            : undefined;
    const projectUrl = branding?.projectUrl;
    const reviewedSlug = projectUrl?.slice(`${origin}/project/`.length, -1);
    if (
        projectUrl !== undefined &&
        (!reviewedSlug ||
            (reviewedSlug !== permanentAddress &&
                !publicProjectSlugSchema.safeParse(reviewedSlug).success) ||
            projectUrl !== `${origin}/project/${reviewedSlug}/`)
    )
        return undefined;

    const keepProject =
        reviewedSlug !== undefined &&
        (reviewedSlug === currentSlug || reviewedSlug === permanentAddress);
    const conversations: AuthorizedConversation[] = [];
    let linkedProjectSlug = keepProject ? reviewedSlug : undefined;
    for (const row of rows) {
        const {
            conversationId,
            title,
            slugId,
            conversationUrlSnapshot,
            includeLink,
        } = row;
        if (!conversationLinkSlugIdSchema.safeParse(slugId).success)
            return undefined;
        const standalone = buildConversationLinkUrl({
            segment,
            baseUrl,
            conversationSlugId: slugId,
            route: { kind: "conversation" },
        });
        let url = standalone;
        if (conversationUrlSnapshot === null) {
            // Only pre-review deliveries can lack a snapshot.
            if (
                currentSlug &&
                publicProjectSlugSchema.safeParse(currentSlug).success &&
                row.autoProvisionedForOrganizationId === null
            ) {
                linkedProjectSlug = currentSlug;
                url = buildConversationLinkUrl({
                    baseUrl,
                    conversationSlugId: slugId,
                    route: { kind: "project", projectSlug: currentSlug },
                });
            }
        } else if (conversationUrlSnapshot !== standalone) {
            const slug = conversationUrlSnapshot.slice(
                `${origin}/project/`.length,
                -`/${segment}/${slugId}/`.length,
            );
            if (
                !publicProjectSlugSchema.safeParse(slug).success ||
                (reviewedSlug !== undefined && slug !== reviewedSlug) ||
                conversationUrlSnapshot !==
                    `${origin}/project/${slug}/${segment}/${slugId}/`
            )
                return undefined;
            if (slug === currentSlug) {
                linkedProjectSlug = slug;
                url = conversationUrlSnapshot;
            }
        }
        conversations.push({ conversationId, title, url, includeLink });
    }
    if (!hasConversations(conversations)) return undefined;
    return {
        origin,
        linkedProjectSlug,
        requiresListing: segment === "conversation",
        branding:
            branding && projectUrl && !keepProject
                ? { ...branding, projectUrl: undefined }
                : branding,
        conversations,
    };
}
