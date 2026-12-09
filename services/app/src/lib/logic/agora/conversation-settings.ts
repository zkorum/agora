import { z } from "zod";

import { projectSurveySchema } from "../../../../../shared/src/projectSurvey.js";
import {
  countUnicodeCodePoints,
  MAX_LENGTH_CONVERSATION_BODY,
  MAX_LENGTH_CONVERSATION_TITLE,
} from "../../../../../shared/src/shared.js";
import {
  linkedConversationSchema,
  type LinkedConversationSource,
} from "./linked-conversation.js";
import { rankingConfigSchema } from "./plural-voting.js";
import { prioritizationMethods } from "./prioritization-method.js";
import {
  projectAuthenticationSchema,
  projectEmailUpdatesSchema,
  projectLanguageSettingsSchema,
} from "./project-creation.js";

export const resultInputModeSchema = z.enum(["closing", "live"]);
export type ResultInputMode = z.infer<typeof resultInputModeSchema>;

export const conversationSettingsSchema = z.strictObject({
  defaultResultInputMode: resultInputModeSchema.optional(),
  activitySurvey: projectSurveySchema.optional(),
  // An absent override follows the project, even when its default changes.
  authentication: projectAuthenticationSchema.optional(),
  emailUpdates: projectEmailUpdatesSchema.optional(),
  languageSettings: projectLanguageSettingsSchema.optional(),
  isIndexed: z.boolean().optional(),
  aiLabelingEnabled: z.boolean().optional(),
  preferredOpinionGroupCount: z.int().min(2).max(6).nullable().optional(),
});
export type ConversationSettings = z.infer<typeof conversationSettingsSchema>;
export function defaultResultInputMode(
  settings?: ConversationSettings,
): ResultInputMode {
  return settings?.defaultResultInputMode ?? "closing";
}

const descriptionWithinLimit = z
  .string()
  .refine(
    (text) => countUnicodeCodePoints(text) <= MAX_LENGTH_CONVERSATION_BODY,
  );
// The settings dialog and Setup form edit the same published name and description.
export const submittedConversationDetails = {
  title: z.string().trim().min(1).max(MAX_LENGTH_CONVERSATION_TITLE),
  description: z.string().trim().pipe(descriptionWithinLimit),
};

export function acceptsConversationSettings({
  conversationType,
  settings,
}: {
  conversationType: z.infer<typeof participationSettingsSchema>["kind"];
  settings: ConversationSettings | undefined;
}): boolean {
  if (!settings || conversationType === "polis") return true;
  if (
    settings.aiLabelingEnabled !== undefined ||
    settings.preferredOpinionGroupCount !== undefined
  )
    return false;
  return (
    conversationType === "prioritizing" ||
    settings.defaultResultInputMode === undefined
  );
}

const participationSettingsSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("polis"),
    allowNewOpinions: z.boolean(),
    display: z.enum(["feed", "deck"]),
  }),
  z
    .strictObject({
      kind: z.literal("prioritizing"),
      method: z.enum(prioritizationMethods).optional(),
      allowParticipantStatements: z.boolean(),
      allowOpposition: z.boolean(),
      rankingConfig: rankingConfigSchema.optional(),
    })
    .refine((p) => !p.rankingConfig || p.method === "qv"),
  z.strictObject({
    kind: z.literal("gathering"),
    gatheringMode: z.enum(["new", "amend"]),
    allowNewResponses: z.boolean(),
    responseVisibility: z.enum(["everyone", "facilitators"]),
  }),
]);

export const conversationEditorSettingsSchema = z
  .strictObject({
    title: z.string().max(MAX_LENGTH_CONVERSATION_TITLE),
    description: descriptionWithinLimit,
    settings: conversationSettingsSchema.optional(),
    participation: participationSettingsSchema,
    linkedConversation: linkedConversationSchema.optional(),
  })
  .refine(
    ({ participation, settings }) =>
      acceptsConversationSettings({
        conversationType: participation.kind,
        settings,
      }),
    {
      path: ["settings"],
      message: "Analysis settings do not apply to this activity type",
    },
  );
export type ConversationEditorSettings = z.infer<
  typeof conversationEditorSettingsSchema
>;

/** Apply source defaults only when the facilitator changes the linked activity. */
export function linkedParticipationSettings({
  participation,
  source,
}: {
  participation: ConversationEditorSettings["participation"];
  source: LinkedConversationSource;
}): ConversationEditorSettings["participation"] {
  if (source.conversationType !== "gathering") return participation;
  switch (participation.kind) {
    case "gathering":
      return {
        ...participation,
        gatheringMode: "amend",
        allowNewResponses: false,
        responseVisibility:
          source.responseVisibility ?? participation.responseVisibility,
      };
    case "prioritizing":
      return {
        ...participation,
        method: "qv",
        allowParticipantStatements: false,
      };
    case "polis":
      return participation;
  }
}

export function initialConversationSettings({
  kind,
  title,
}: {
  kind: ConversationEditorSettings["participation"]["kind"];
  title: string;
}): ConversationEditorSettings {
  const details = { title, description: "" };
  switch (kind) {
    case "polis":
      return {
        ...details,
        participation: { kind, allowNewOpinions: true, display: "feed" },
      };
    case "gathering":
      return {
        ...details,
        participation: {
          kind,
          gatheringMode: "new",
          allowNewResponses: true,
          responseVisibility: "everyone",
        },
      };
    case "prioritizing":
      return {
        ...details,
        participation: {
          kind,
          allowParticipantStatements: false,
          allowOpposition: true,
        },
      };
  }
}

// A draft can exist before the first Settings save. A submitted dialog must
// have a name, just like the published setup; older stored drafts remain readable.
export const submittedEditorSettingsSchema =
  conversationEditorSettingsSchema.safeExtend(submittedConversationDetails);
