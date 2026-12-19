import { z } from "zod";

import { ZodSupportedDisplayLanguageCodes } from "../../../../../shared/src/languages.js";
import { participationModeValues } from "../../../../../shared/src/participationMode.js";
import { MAX_LENGTH_TITLE } from "../../../../../shared/src/shared.js";

export const projectAuthenticationSchema = z.enum(participationModeValues);
export const projectEmailUpdatesSchema = z.enum(["off", "ask"]);
export const projectLanguageSchema = z.enum(
  ZodSupportedDisplayLanguageCodes.options,
);
// The backend combines the detected original with at most two selected targets.
export const projectTargetLanguageLimit = 2;
export const projectLanguageSettingsSchema = z
  .object({
    dynamicTranslationEnabled: z.boolean(),
    targetLanguageCodes: z
      .array(projectLanguageSchema)
      .max(projectTargetLanguageLimit)
      .refine((codes) => new Set(codes).size === codes.length),
  })
  .strict();
export const projectTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_LENGTH_TITLE);
export type ProjectLanguageCode = z.infer<typeof projectLanguageSchema>;

export interface CreateProjectInput {
  owners: readonly string[];
  projectTitle: string;
  body: string;
  authentication: z.infer<typeof projectAuthenticationSchema>;
  emailUpdates: z.infer<typeof projectEmailUpdatesSchema>;
  contact?: { email: string };
  languageSettings: z.infer<typeof projectLanguageSettingsSchema>;
}
