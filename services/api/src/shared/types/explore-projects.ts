/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { shortSlugIdSchema } from "./zod-slug-id.js";
import { readingTranslation } from "./reading-translation.js";
import { organizationHandle } from "./organization-handles.js";
import { projectAddressSchema } from "./project-links.js";
import { projectBannerGradientValues } from "./project.js";
import { zodHttpsUrl } from "./zod-url.js";

export const explorePreviewSize = z.union([z.literal(2), z.literal(4)]);
export const exploreProjectSearch = z.string().max(200).trim().min(1);
export const exploreProjectContinuation = z
    .string()
    .max(4096)
    .regex(/^[A-Za-z0-9_-]+$/);

const kind = z.enum(["active", "new", "search"]);

export const exploreProjectShelvesRequest = z.strictObject({
    previewSize: explorePreviewSize,
});

export const exploreProjectPageRequest = z.union([
    z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("active") }),
        z.strictObject({
            kind: z.literal("new"),
            previewSize: explorePreviewSize,
        }),
        z.strictObject({
            kind: z.literal("search"),
            query: exploreProjectSearch,
        }),
    ]),
    z.strictObject({ kind, after: exploreProjectContinuation }),
]);

const card = z.strictObject({
    translation: readingTranslation.optional(),
    publicSlug: projectAddressSchema,
    title: z.string(),
    description: z.string().optional(),
    sourceVersion: z.uuid(),
    createdAt: z.iso.datetime(),
    imageUrl: z.string().optional(),
    bannerGradient: z.enum(projectBannerGradientValues).optional(),
    conversationCount: z.int().nonnegative(),
    weeklyParticipantCount: z.int().positive().optional(),
    credits: z.array(
        z.strictObject({
            role: z.enum(["project_owner", "partner", "sponsor"]),
            displayName: z.string(),
            organizationHandle: organizationHandle.optional(),
            organizationSlugId: shortSlugIdSchema.optional(),
            websiteUrl: zodHttpsUrl.optional(),
            imageUrl: z.string().optional(),
        }),
    ),
});

export const exploreProjectPageResponse = z.strictObject({
    projects: z.array(card),
    next: exploreProjectContinuation.optional(),
});

const preview = exploreProjectPageResponse.extend({
    start: exploreProjectContinuation.optional(),
});

export const exploreProjectShelvesResponse = z.strictObject({
    active: preview,
    newest: preview,
});
