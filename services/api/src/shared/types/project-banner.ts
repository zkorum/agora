/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { projectBannerGradientValues } from "./project.js";
import { projectSlugIdSchema } from "./project-links.js";
import {
    mediaAssetSlugId,
    organizationImageMaxBytes,
} from "./organization-profile.js";

export const readProjectBannerRequest = z.strictObject({
    projectSlugId: projectSlugIdSchema,
});

const bannerRevision = z.string().regex(/^[a-f0-9]{64}$/);
const projectBannerGradient = z.enum(projectBannerGradientValues);

export const projectBannerEditState = z.strictObject({
    revision: bannerRevision,
    uploadsEnabled: z.boolean(),
    automaticGradient: projectBannerGradient,
    gradient: projectBannerGradient.optional(),
    banner: z.strictObject({
        url: z.url(),
        assetSlugId: mediaAssetSlugId.optional(),
    }).optional(),
});

export const uploadProjectBannerRequest = readProjectBannerRequest.extend({
    assetSlugId: mediaAssetSlugId,
    file: z.file().min(1).max(organizationImageMaxBytes),
});

export const saveProjectBannerRequest = readProjectBannerRequest.extend({
    expectedRevision: bannerRevision,
    change: z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("replace"), assetSlugId: mediaAssetSlugId }),
        z.strictObject({ kind: z.literal("gradient"), gradient: projectBannerGradient }),
        z.strictObject({ kind: z.literal("remove") }),
    ]),
});

export type SaveProjectBannerRequest = z.infer<typeof saveProjectBannerRequest>;
