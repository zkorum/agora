import type { UpdateConversationRequest } from "@/shared/types/dto.js";
import type { InheritableProjectLanguageSettingsInput } from "./translationLanguageSetting.js";

export type ConversationTranslationSelection =
    | {
          source: "project_inherited";
          projectLanguageSettings: InheritableProjectLanguageSettingsInput;
      }
    | {
          source: "conversation_override";
          multilingualSetting: UpdateConversationRequest["multilingualSetting"];
      };
