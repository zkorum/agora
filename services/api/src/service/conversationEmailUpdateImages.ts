import type { EmailBranding } from "@/shared/branding/emailBranding.js";
import { parsePublicImageUrl } from "@/utils/organizationLogic.js";
export { resolvePublicImageUrl as resolveConversationEmailImage } from "@/utils/organizationLogic.js";

export function conversationEmailImageOrigins(
    branding: EmailBranding,
): string[] {
    // Only server-resolved branding can expand the preview's image policy;
    // facilitator-authored message HTML cannot add image origins.
    const images = [
        branding.imageUrl,
        branding.bannerImageUrl,
        ...(branding.attributions?.map((entry) => entry.imageUrl) ?? []),
    ];
    return [
        ...new Set(
            images.flatMap((value) => {
                const url = parsePublicImageUrl(value);
                return url === undefined ? [] : [url.origin];
            }),
        ),
    ];
}
