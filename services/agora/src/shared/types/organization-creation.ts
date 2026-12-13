/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { ZodSupportedDisplayLanguageCodes } from "../languages.js";
import { MAX_LENGTH_NAME_CREATOR } from "../shared.js";
import {
    organizationHandle,
    readOrganizationHandleRequest,
} from "./organization-handles.js";

export const createManagedOrganizationRequest =
    readOrganizationHandleRequest.extend({
        displayName: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
        defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
    });

export const createManagedOrganizationResponse =
    readOrganizationHandleRequest.extend({
        organizationHandle,
    });
