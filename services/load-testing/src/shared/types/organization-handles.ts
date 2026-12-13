/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { MAX_LENGTH_NAME_CREATOR } from "../shared.js";

export const organizationHandle = z
    .string()
    .max(MAX_LENGTH_NAME_CREATOR)
    .regex(/^[a-z0-9_]+(?:-[a-z0-9_]+)*$/)
    .regex(/[a-z0-9]/);
const organizationSlugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
const profile = z.strictObject({
    organizationSlugId,
    organizationHandle,
    displayName: z.string(),
    description: z.string().optional(),
    imageUrl: z.string().optional(),
    websiteUrl: z.string().optional(),
    projectCount: z.number().int().nonnegative(),
});
const search = z.string().trim().max(200).optional();
export const organizationDirectoryRequest = z.strictObject({
    query: search,
    after: organizationHandle.optional(),
});
export const organizationDirectoryResponse = z.strictObject({
    organizations: z.array(profile),
    next: organizationHandle.optional(),
});
export const organizationProfileRequest = z.strictObject({
    organizationHandle,
    query: search,
    after: z.string().max(MAX_LENGTH_NAME_CREATOR).optional(),
});
export const organizationProfileResponse = z.discriminatedUnion("found", [
    z.strictObject({ found: z.literal(false) }),
    z.strictObject({
        found: z.literal(true),
        profile: profile.extend({ coverImageUrl: z.string().optional() }),
        projects: z.array(
            z.strictObject({
                publicSlug: z.string(),
                sourceVersion: z.uuid(),
                title: z.string(),
                description: z.string().optional(),
            }),
        ),
        next: z.string().optional(),
    }),
]);
export const readOrganizationHandleRequest = z.strictObject({
    organizationSlugId,
});
export const organizationHandleState = z.strictObject({ organizationHandle });
export const changeOrganizationHandleRequest = z.strictObject({
    organizationSlugId,
    expectedHandle: organizationHandle,
    organizationHandle,
});
