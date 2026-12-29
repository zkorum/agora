/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { shortSlugIdSchema as organizationSlugId } from "./zod-slug-id.js";
import { MAX_LENGTH_NAME_CREATOR } from "../shared.js";

export const organizationHandle = z
    .string()
    .max(MAX_LENGTH_NAME_CREATOR)
    .regex(/^[a-z0-9_]+(?:-[a-z0-9_]+)*$/)
    .regex(/[a-z0-9]/);
export const organizationDirectoryEntry = z.strictObject({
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
    organizations: z.array(organizationDirectoryEntry),
    next: organizationHandle.optional(),
});
export const readOrganizationHandleRequest = z.strictObject({
    organizationSlugId,
});
export const organizationHandleState = z.strictObject({ organizationHandle });
export const changeOrganizationHandleRequest = z.strictObject({
    organizationSlugId,
    expectedHandle: organizationHandle,
    organizationHandle,
});
