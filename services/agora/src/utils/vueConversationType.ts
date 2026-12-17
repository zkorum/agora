import type { ConversationTypeConfig } from "src/shared/types/zod";

type VueConversationTypeConfig =
  | Extract<ConversationTypeConfig, { conversationType: "polis" }>
  | (Extract<ConversationTypeConfig, { prioritizationType: "comparisons" }> & {
      comparisonMethod: "bws";
    });

export function isVueConversationType<T extends ConversationTypeConfig>(
  config: T
): config is T & VueConversationTypeConfig {
  return (
    config.conversationType === "polis" ||
    (config.conversationType === "prioritizing" &&
      config.prioritizationType === "comparisons" &&
      config.comparisonMethod === "bws")
  );
}
