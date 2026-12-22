import { z } from "zod";

import { ZodSupportedDisplayLanguageCodes } from "../../../../../shared/src/languages.js";
import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
import { MAX_LENGTH_TITLE } from "../../../../../shared/src/shared.js";

export const projectEmailUpdatesSchema = z.enum(["off", "ask"]);
export const projectLanguageSchema = z.enum(
  ZodSupportedDisplayLanguageCodes.options,
);
export const projectTargetLanguageLimit = 2;
export const projectLanguageSettingsSchema = z
  .object({
    dynamicTranslationEnabled: z.boolean(),
    targetLanguageCodes: z
      .array(projectLanguageSchema)
      .max(projectTargetLanguageLimit)
      .refine((codes) => new Set(codes).size === codes.length),
  })
  .strict()
  .refine(
    ({ dynamicTranslationEnabled, targetLanguageCodes }) =>
      dynamicTranslationEnabled || targetLanguageCodes.length === 0,
  );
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
  authentication: ParticipationMode;
  emailUpdates: z.infer<typeof projectEmailUpdatesSchema>;
  contact?: { email: string };
  languageSettings: z.infer<typeof projectLanguageSettingsSchema>;
}
