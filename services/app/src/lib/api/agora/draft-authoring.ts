import * as m from "#lib/paraglide/messages.js";
import type { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";
import {
  type ConversationEditorSettings,
  initialConversationSettings,
} from "$logic/agora/conversation-settings.js";
import { gatheringAnswerLimits } from "$logic/agora/gathering-format.js";

import type {
  ConversationSetup,
  CreatedProjectConversation,
} from "./conversation-setup.js";
import type { ProjectConversationDraft } from "./projects.js";

export function editorSettingsFromConversation(
  conversation: CreatedProjectConversation,
): ConversationEditorSettings {
  const { setup, settings } = conversation;
  const details = {
    title: setup.title,
    description: setup.description,
    settings,
    linkedConversation: conversation.linkedConversation,
  };
  const kind = setup.conversationType;
  switch (kind) {
    case "polis":
      return {
        ...details,
        participation: {
          kind,
          display: setup.display,
          allowNewOpinions: setup.allowNewOpinions,
        },
      };
    case "gathering":
      return {
        ...details,
        participation: {
          kind,
          gatheringMode: conversation.linkedConversation ? "amend" : "new",
          allowNewResponses: setup.allowNewResponses,
          responseVisibility: setup.responseVisibility,
        },
      };
    case "prioritizing":
      return {
        ...details,
        participation: {
          kind,
          method:
            setup.prioritizationType === "qv" ? "qv" : setup.comparisonMethod,
          allowOpposition:
            setup.prioritizationType === "qv" && setup.allowOpposition,
          ...(setup.prioritizationType === "qv" &&
            setup.rankingConfig && { rankingConfig: setup.rankingConfig }),
          allowParticipantStatements:
            setup.prioritizationType === "comparisons" &&
            setup.allowParticipantStatements,
        },
      };
  }
}

export function editorContent({
  source,
  seedIds,
}: {
  source: ConversationSetup;
  seedIds?: readonly string[];
}): ReturnType<typeof draftAuthoringContentSchema.parse> {
  if (source.conversationType === "gathering") {
    return {
      format: source.responseFormat,
      statements: [],
      responses: source.seedGatheringResponses.map((answers, index) => ({
        id: seedIds?.[index] ?? crypto.randomUUID(),
        answers,
      })),
    };
  }
  const statements =
    "seedStatements" in source
      ? source.seedStatements.map((row) => row.content)
      : source.seedOpinions;
  return {
    format: [],
    responses: [],
    statements: statements.map((content, index) => ({
      id: seedIds?.[index] ?? crypto.randomUUID(),
      content,
    })),
  };
}

/** Create and source readiness use the same title and content defaults. */
export function draftAuthoringInputs(draft: ProjectConversationDraft) {
  const saved = draft.editorSettings;
  const settings = saved?.title.trim()
    ? saved
    : saved
      ? { ...saved, title: m.project_workspace_activity_untitled() }
      : initialConversationSettings({
          kind: draft.conversationType,
          title: m.project_workspace_activity_untitled(),
        });
  const content = draft.authoringContent ?? {
    statements: [],
    responses: [],
    // Field keys in an authoring template are local to its format. A linked
    // draft can already have answers referencing these keys before either
    // activity opens; regenerating them on reload would orphan those answers.
    format:
      draft.conversationType === "gathering"
        ? [
            {
              fieldId: "77869f8a-859b-49ac-b678-13838e083e92",
              label: m.authoring_title(),
              required: true,
              characterLimit: gatheringAnswerLimits.short,
            },
            {
              fieldId: "c6d69159-9238-4d7f-8b64-b1b4fac7e1d4",
              label: m.project_create_body(),
              required: true,
              characterLimit: gatheringAnswerLimits.long,
            },
          ]
        : [],
  };
  return { settings, content };
}
