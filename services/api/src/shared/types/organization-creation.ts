/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { ZodSupportedDisplayLanguageCodes } from "../languages.js";
import { MAX_LENGTH_NAME_CREATOR } from "../shared.js";
import {
    organizationHandle,
    readOrganizationHandleRequest,
} from "./organization-handles.js";

export function organizationHandleFromName(displayName: string): string {
    return (
        displayName
            .normalize("NFKD")
            .toLowerCase()
            .replace(/\p{M}/gu, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-/, "")
            .slice(0, MAX_LENGTH_NAME_CREATOR)
            .replace(/-$/, "") || "organization"
    );
}

export const createManagedOrganizationRequest =
    readOrganizationHandleRequest.extend({
        displayName: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
        organizationHandle: organizationHandle.optional(),
        defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
    });

export const createManagedOrganizationResponse =
    readOrganizationHandleRequest.extend({
        organizationHandle,
    });
