/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { ZodSupportedDisplayLanguageCodes } from "../languages.js";
import { MAX_LENGTH_DESCRIPTION_CREATOR, MAX_LENGTH_NAME_CREATOR } from "../shared.js";
import { exploreProjectContinuation, exploreProjectPageResponse } from "./explore-projects.js";
import { zodHttpsUrl } from "./zod-url.js";
import {
    organizationDirectoryEntry,
    organizationDirectoryRequest,
    organizationHandle,
    readOrganizationHandleRequest,
} from "./organization-handles.js";

export const organizationProfileRequest = organizationDirectoryRequest.extend({
    organizationHandle,
    after: exploreProjectContinuation.optional(),
});
export const organizationProfileResponse = z.discriminatedUnion("found", [
    z.strictObject({ found: z.literal(false) }),
    exploreProjectPageResponse.extend({
        found: z.literal(true),
        profile: organizationDirectoryEntry.extend({ coverImageUrl: z.string().optional() }),
    }),
]);

export const mediaAssetSlugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
export const organizationImageMaxBytes = 5 * 1024 * 1024;
const text = z.strictObject({
    displayName: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
    description: z.string().trim().max(MAX_LENGTH_DESCRIPTION_CREATOR),
});
const localization = text.extend({ languageCode: ZodSupportedDisplayLanguageCodes });
const image = z.strictObject({ url: z.string(), assetSlugId: mediaAssetSlugId.optional() });
const imageChange = z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("remove") }),
    z.strictObject({ kind: z.literal("replace"), assetSlugId: mediaAssetSlugId }),
]);
export const organizationProfileEditState = z.strictObject({
    organizationHandle,
    websiteUrl: zodHttpsUrl.optional(),
    defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
    original: text,
    localizations: z.array(localization),
    logo: image.optional(),
    cover: image.optional(),
    revision: z.string(),
    uploadsEnabled: z.boolean(),
});
export const saveOrganizationProfileRequest = readOrganizationHandleRequest.extend({
    expectedRevision: z.string().max(512),
    websiteUrl: z.union([zodHttpsUrl, z.literal("")]).optional(),
    original: text.optional(),
    localizations: z.array(localization).max(ZodSupportedDisplayLanguageCodes.options.length).optional(),
    logo: imageChange.optional(),
    cover: imageChange.optional(),
});
export const uploadOrganizationImageRequest = readOrganizationHandleRequest.extend({
    assetSlugId: mediaAssetSlugId,
    purpose: z.enum(["logo", "cover"]).optional(),
    file: z.file().min(1).max(organizationImageMaxBytes),
});
export const uploadOrganizationImageResponse = z.strictObject({ assetSlugId: mediaAssetSlugId });
