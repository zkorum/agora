import { z } from "zod";

import {
  MAX_LENGTH_DESCRIPTION_CREATOR,
  MAX_LENGTH_NAME_CREATOR,
} from "../../../../../shared/src/shared.js";

export const organizationImageTypes = ["image/jpeg", "image/png", "image/webp"];
export const organizationImageMaxBytes = 5 * 1024 * 1024;
const organizationImage = z
  .file()
  .min(1)
  .max(organizationImageMaxBytes)
  .mime(organizationImageTypes);
export const organizationProfileSchema = z.strictObject({
  name: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
  description: z.string().trim().max(MAX_LENGTH_DESCRIPTION_CREATOR),
  logo: organizationImage.optional(),
  cover: organizationImage.optional(),
});
