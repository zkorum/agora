import type { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";
import { prioritizationItemText } from "$logic/agora/prioritization-item.js";

import { getSeedOpinionComparisonKey } from "../../../../../shared/src/seedOpinions.js";

export type AuthoringContent = ReturnType<
  typeof draftAuthoringContentSchema.parse
>;
export type Answers = AuthoringContent["responses"][number]["answers"];

export function isDuplicateSeedStatement({
  statements,
  id,
  plainText,
  prioritizing,
}: {
  statements: Readonly<AuthoringContent["statements"]>;
  id: string | undefined;
  plainText: string;
  prioritizing: boolean;
}): boolean {
  const candidate = getSeedOpinionComparisonKey(plainText);
  return statements.some((row) => {
    if (row.id === id) return false;
    const text = prioritizing
      ? prioritizationItemText(row.content)
      : row.content;
    return getSeedOpinionComparisonKey(text) === candidate;
  });
}
