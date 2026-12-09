import {
  type CreatedProjectConversation,
  setupPrioritizationMethod,
} from "#lib/api/agora/conversation-setup.js";

export function emailUpdateActivityFromConversation({
  id,
  setup,
}: Pick<CreatedProjectConversation, "id" | "setup">) {
  const { conversationType: kind, title } = setup;
  return kind === "prioritizing"
    ? { id, title, kind, method: setupPrioritizationMethod(setup) }
    : { id, title, kind };
}

export type EmailUpdateActivity = ReturnType<
  typeof emailUpdateActivityFromConversation
>;
