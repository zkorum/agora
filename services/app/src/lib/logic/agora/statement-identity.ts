import * as m from "#lib/paraglide/messages.js";

import type { ContentAuthor } from "./content-author.js";

/** Anonymous/guest labels are not usernames and must not seed a personal avatar. */
export type StatementParticipant =
  | { readonly username: string; readonly mine?: boolean }
  | { readonly label: "anonymous" | "guest" | "you" };

export interface SubmittedStatementIdentity {
  readonly kind: "submitted";
  readonly participant: StatementParticipant;
  readonly createdAt: number;
}

const participantLabels = {
  anonymous: m.gathering_analysis_anonymous,
  guest: m.statement_author_guest,
  you: m.statement_author_you,
};

export function submittedStatementAuthor({
  participant,
  createdAt,
}: SubmittedStatementIdentity): ContentAuthor & { timestamp: number } {
  return {
    ...("username" in participant
      ? {
          username: participant.username,
          name: participant.mine ? participantLabels.you() : undefined,
        }
      : { name: participantLabels[participant.label]() }),
    timestamp: createdAt,
  };
}

export type StatementIdentity =
  | SubmittedStatementIdentity
  | { readonly kind: "deleted-account"; readonly createdAt?: number }
  | { readonly kind: "redacted" }
  | {
      /** Historical linked publications retain activity-level credit only:
       * an individual configured statement can have unknown provenance. */
      readonly kind: "seed" | "linked" | "configured";
      readonly createdAt?: number;
      /** A published comparison can explicitly credit a configured item.
       * Its public metadata need not include an individual creation date. */
      readonly credit?: ContentAuthor;
    };
