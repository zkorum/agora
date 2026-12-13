import type { Locale } from "#lib/paraglide/runtime.js";
import type { StatementIdentity } from "$logic/agora/statement-identity.js";

import { ApiRequestError } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationParticipantComparisonsChange,
  postApiV1ConversationParticipantComparisonsRead,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantComparisonsChangeData,
  PostApiV1ConversationParticipantComparisonsReadResponse,
} from "./generated/types.gen.js";
import {
  boundedBallotRequest as bounded,
  confirmWrite,
} from "./write-recovery.js";

export type ComparisonBallot =
  PostApiV1ConversationParticipantComparisonsReadResponse;
export type BallotChange =
  PostApiV1ConversationParticipantComparisonsChangeData["body"];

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

export async function reconcileBallot({
  change,
  checkOnly,
  identify,
  onChecking,
  onError,
  ...scope
}: Scope & {
  change: BallotChange;
  checkOnly: boolean;
  identify: () => Promise<boolean>;
  onChecking: () => void;
  onError: (error: unknown) => void;
}) {
  let outcome: ComparisonBallot | undefined;
  async function read() {
    onChecking();
    if (!(await identify())) return false;
    const data = await readBallot({
      ...scope,
      operationId: change.operationId,
    });
    if (data.operationConfirmed) outcome = data;
    return data.operationConfirmed;
  }
  async function write() {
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
    if (!data.success)
      throw new ApiRequestError({
        kind: "http",
        status: 403,
        retryAfter: null,
      });
  }
  const options = { signal: scope.signal, read, onReadError: onError };
  const confirmed = await confirmWrite({
    ...options,
    write: checkOnly ? undefined : write,
  });
  // Even an acknowledged mutation needs a fresh authorized task before turning.
  if (confirmed && !outcome) await confirmWrite(options);
  return outcome;
}
