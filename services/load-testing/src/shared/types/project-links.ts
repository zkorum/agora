/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { MAX_LENGTH_NAME_CREATOR } from "../shared.js";
import { shortSlugIdSchema } from "./zod-slug-id.js";

export const projectInvitationPrefix = "p_";
export const projectSlugIdSchema = shortSlugIdSchema;
// The conversation column is varchar(8); existing URL-safe IDs may be shorter.
export const conversationLinkSlugIdSchema = z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,8}$/);
export const publicProjectSlugSchema = z
    .string()
    .max(MAX_LENGTH_NAME_CREATOR)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const projectInvitationAddressSchema = z
    .string()
    .regex(/^p_[A-Za-z0-9_-]{7}$/);
export const projectAddressSchema = z.union([
    projectInvitationAddressSchema,
    publicProjectSlugSchema,
]);
