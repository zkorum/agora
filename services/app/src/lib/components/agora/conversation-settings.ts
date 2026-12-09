import { createContext } from "svelte";

import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";
import type {
  LinkedConversation,
  LinkedConversationSource,
  MappingGenerationStatus,
} from "$logic/agora/linked-conversation.js";

import type { AuthoringContent } from "./conversation-authoring.js";
import type { SampleOpinionReview } from "./sample-moderation-opinions.js";

export type ParticipationSettings = ConversationEditorSettings["participation"];
export type SettingsField = "name" | "description";
export type WorkspaceTab = "setup" | "moderation" | "analysis";
export type ConversationSettingsTarget = { opener: HTMLElement | undefined } & (
  | { field: SettingsField | "visibility" | "email-updates" }
  | { field: "survey"; pin: { questionId: string; version: number } }
);
export const [getConversationSettings, setConversationSettings] =
  createContext<{
    readonly applied: ConversationEditorSettings | undefined;
    readonly dirty: boolean;
    readonly mappingGenerationStatus: MappingGenerationStatus;
    readonly tab: WorkspaceTab;
    readonly projectSources: readonly LinkedConversationSource[];
    readonly linkedSources: readonly LinkedConversationSource[];
    getSampleOpinionReview: () => SampleOpinionReview;
    edit: (target: ConversationSettingsTarget) => void;
    setParticipation: (
      participation: ParticipationSettings,
      closeMappingIds?: string[],
    ) => boolean;
    setLinkedConversation: (input: {
      link: LinkedConversation | undefined;
      participation: ParticipationSettings;
    }) => boolean;
    readonly content: AuthoringContent | undefined;
    replaceContent: (content: AuthoringContent) => boolean;
  }>();
