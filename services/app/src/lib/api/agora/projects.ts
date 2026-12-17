import type { LinkedConversationType } from "$logic/agora/linked-conversation.js";

export const draftTypes = [
  "gathering",
  "polis",
  "prioritizing",
] as const satisfies readonly LinkedConversationType[];
export type DraftType = (typeof draftTypes)[number];
