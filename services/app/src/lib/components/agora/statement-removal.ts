import { createContext } from "svelte";

import type { PostApiV1ConversationParticipantStatementRemoveData } from "#lib/api/generated/types.gen.js";

type Request = PostApiV1ConversationParticipantStatementRemoveData["body"];
export interface RemovalReview {
  body: Request;
  content: string;
  trigger: HTMLElement;
  removed?: () => void;
}

// The confirmation must outlive a card removed by its own realtime event.
export const [getStatementRemoval, setStatementRemoval] =
  createContext<(review: RemovalReview) => void>();
