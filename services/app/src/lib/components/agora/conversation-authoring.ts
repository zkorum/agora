import type { ConversationSetup } from "#lib/api/agora/conversation-setup.js";
import type { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";
import { prioritizationItemText } from "$logic/agora/prioritization-item.js";

import { getSeedOpinionComparisonKey } from "../../../../../shared/src/seedOpinions.js";

type GatheringSetup = Extract<
  ConversationSetup,
  { conversationType: "gathering" }
>;
export type Answers = GatheringSetup["seedGatheringResponses"][number];
export type AuthoringContent = ReturnType<
  typeof draftAuthoringContentSchema.parse
>;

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

export function sameAnswers({
  left,
  right,
}: {
  left: Answers;
  right: Answers;
}): boolean {
  return (
    left === right ||
    (left.length === right.length &&
      left.every((answer, index) => {
        const other = right[index];
        return other.fieldId === answer.fieldId && other.value === answer.value;
      }))
  );
}
