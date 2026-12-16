/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";

export const zodSlugId = z.string().max(10);
export const shortSlugIdSchema = z.string().regex(/^[A-Za-z0-9_-]{7}$/);
