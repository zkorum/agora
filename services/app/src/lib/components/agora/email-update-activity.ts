import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";

export type EmailUpdateActivity = {
  id: string;
  title: string;
  conversationSlugId?: string;
} & (
  | { kind: "gathering" | "polis"; method?: never }
  | {
      kind: "prioritizing";
      method?: PrioritizationMethod;
    }
);
