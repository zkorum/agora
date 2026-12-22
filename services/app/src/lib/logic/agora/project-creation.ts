import { z } from "zod";

import {
  newProjectLanguageSettings,
  projectTargetLanguageLimit as languageLimit,
  ZodSupportedDisplayLanguageCodes,
} from "../../../../../shared/src/languages.js";
import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
import { MAX_LENGTH_TITLE } from "../../../../../shared/src/shared.js";

export const projectEmailUpdatesSchema = z.enum(["off", "ask"]);
export const projectLanguageSchema = ZodSupportedDisplayLanguageCodes;
export const projectTargetLanguageLimit = languageLimit;
export const projectLanguageSettingsSchema = newProjectLanguageSettings;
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
