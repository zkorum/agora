/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { shortSlugIdSchema } from "./zod-slug-id.js";
import { projectSlugIdSchema } from "./project-links.js";
import { ZodSupportedDisplayLanguageCodes } from "../languages.js";
import { MAX_LENGTH_DESCRIPTION_CREATOR, MAX_LENGTH_NAME_CREATOR } from "../shared.js";
import { projectOrganizationAttributionRoleValues } from "./project.js";
import { mediaAssetSlugId, organizationImageMaxBytes } from "./organization-profile.js";
import { organizationHandle } from "./organization-handles.js";
import { zodHttpsUrl } from "./zod-url.js";

const slugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
const name = z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR);
const role = z.enum(projectOrganizationAttributionRoleValues);
const localizedName = z.strictObject({
    languageCode: ZodSupportedDisplayLanguageCodes,
    displayName: name,
});
const externalDetails = z.strictObject({
    defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
    displayName: name,
    description: z.string().trim().max(MAX_LENGTH_DESCRIPTION_CREATOR),
    websiteUrl: zodHttpsUrl.optional(),
    localizations: z.array(localizedName).max(ZodSupportedDisplayLanguageCodes.options.length),
});
const creditIdentity = z.strictObject({ attributionSlugId: slugId, role });
const organizationCredit = creditIdentity.extend({
    source: z.literal("organization"),
    organizationSlugId: shortSlugIdSchema,
});
const externalCredit = creditIdentity.extend(externalDetails.shape).extend({
    source: z.literal("external"),
});
const organizationChoice = z.strictObject({
    organizationSlugId: shortSlugIdSchema,
    displayName: name,
    organizationHandle: organizationHandle.optional(),
});
const credit = z.discriminatedUnion("source", [
    organizationCredit,
    externalCredit.extend({
        imageChange: z.discriminatedUnion("kind", [
            z.strictObject({ kind: z.literal("replace"), assetSlugId: mediaAssetSlugId }),
            z.strictObject({ kind: z.literal("remove") }),
        ]).optional(),
    }),
]);

export const readProjectAttributionsRequest = z.strictObject({
    projectSlugId: projectSlugIdSchema,
});
export const searchProjectAttributionOrganizationsRequest =
    readProjectAttributionsRequest.extend({
        query: z.string().trim().max(200),
        after: shortSlugIdSchema.optional(),
    });
export const searchProjectAttributionOrganizationsResponse = z.strictObject({
    organizations: z.array(organizationChoice),
    next: shortSlugIdSchema.optional(),
});
export const saveProjectAttributionsRequest = readProjectAttributionsRequest.extend({
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    attributions: z.array(credit),
});
export const projectAttributionEditState = z.strictObject({
    revision: z.string(),
    uploadsEnabled: z.boolean(),
    attributions: z.array(z.discriminatedUnion("source", [
        organizationCredit.extend(organizationChoice.shape),
        externalCredit.extend({
            imageUrl: z.url().optional(),
            imageAssetSlugId: mediaAssetSlugId.optional(),
        }),
    ])),
});
export const uploadProjectAttributionImageRequest = readProjectAttributionsRequest.extend({
    assetSlugId: mediaAssetSlugId,
    file: z.file().min(1).max(organizationImageMaxBytes),
});

export type ProjectAttributionEditState = z.infer<typeof projectAttributionEditState>;
export type SaveProjectAttributionsRequest = z.infer<typeof saveProjectAttributionsRequest>;
