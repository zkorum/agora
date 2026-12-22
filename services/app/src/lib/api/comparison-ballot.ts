import type { Locale } from "#lib/paraglide/runtime.js";
import type { StatementIdentity } from "$logic/agora/statement-identity.js";

import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationParticipantComparisonsChange,
  postApiV1ConversationParticipantComparisonsRead,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantComparisonsChangeData,
  PostApiV1ConversationParticipantComparisonsChangeResponse,
  PostApiV1ConversationParticipantComparisonsReadResponse,
} from "./generated/types.gen.js";
import type { ParticipationStatus } from "./participation-onboarding.js";
import {
  boundedBallotRequest as bounded,
  recheckWrite,
  sendWrite,
} from "./write-recovery.js";

export type ComparisonBallot =
  PostApiV1ConversationParticipantComparisonsReadResponse;
export type BallotChange =
  PostApiV1ConversationParticipantComparisonsChangeData["body"];

type Rejection = Extract<
  PostApiV1ConversationParticipantComparisonsChangeResponse,
  { success: false }
>;

export class ComparisonRejectedError extends Error {
  constructor(readonly rejection: Rejection) {
    super(rejection.reason);
  }

  get status(): Exclude<ParticipationStatus, { status: "ready" }> {
    const status = this.rejection.participationStatus;
    if (status.status === "blocked") return status;
    const { nextStep } = status;
    if (nextStep.kind !== "email_updates")
      return { status: "onboarding_required", nextStep };
    return {
      status: "onboarding_required",
      nextStep: {
        kind: "email_updates",
        scope:
          nextStep.action.operation === "set_project_preference"
            ? "project"
            : "conversation",
      },
    };
  }
}

export function comparisonStatementIdentity({
  identity,
  mine,
}: ComparisonBallot["items"][number]): StatementIdentity {
  if (identity.kind === "redacted") return identity;
  const createdAt = Date.parse(identity.createdAt);
  if (identity.kind === "submitted") {
    const { participant } = identity;
    return {
      kind: "submitted",
      createdAt,
      participant:
        "username" in participant ? { ...participant, mine } : participant,
    };
  }
  if (identity.kind === "linked") return { kind: "linked", createdAt };
  const { kind, credit } = identity;
  return {
    kind,
    createdAt,
    credit: credit
      ? { name: credit.displayName, imageUrl: credit.imageUrl }
      : undefined,
  };
}

interface Scope {
  client: Client;
  conversationSlugId: string;
  locale: Locale;
  signal: AbortSignal;
}
export async function readBallot({
  client,
  conversationSlugId,
  locale,
  signal,
  operationId,
}: { operationId?: string } & Scope) {
  const { data } = await bounded({
    signal,
    request: (signal) =>
      postApiV1ConversationParticipantComparisonsRead({
        client,
        body: { conversationSlugId, operationId },
        headers: apiLanguageHeaders(locale),
        cache: "no-store",
        signal,
        throwOnError: true,
      }),
  });
  return data;
}

export interface BallotRecoveryScope extends Scope {
  identify: () => Promise<boolean>;
  onChecking: () => void;
  onError: (error: unknown) => void;
}

export async function recheckBallot({
  operationId,
  identify,
  onChecking,
  onError,
  ...scope
}: BallotRecoveryScope & { operationId: string }) {
  return await recheckWrite({
    signal: scope.signal,
    onReadError: onError,
    async read() {
      onChecking();
      if (!(await identify())) return undefined;
      const ballot = await readBallot({ ...scope, operationId });
      return ballot.operationConfirmed ? ballot : undefined;
    },
  });
}

export async function submitBallotChange({
  change,
  ...scope
}: BallotRecoveryScope & { change: BallotChange }) {
  await sendWrite({
    signal: scope.signal,
    async write() {
      const { data } = await bounded({
        signal: scope.signal,
        request: (signal) =>
          postApiV1ConversationParticipantComparisonsChange({
            client: scope.client,
            headers: apiLanguageHeaders(scope.locale),
            body: change,
            signal,
            throwOnError: true,
          }),
      });
      if (!data.success) throw new ComparisonRejectedError(data);
    },
  });
  return await recheckBallot({ ...scope, operationId: change.operationId });
}
