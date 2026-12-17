import type { Locale } from "#lib/paraglide/runtime.js";
import type { QvAllocationRow } from "$logic/agora/qv-allocation.js";

import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationParticipantQvRead,
  postApiV1PrioritizationQvSave,
  postApiV1PrioritizationQvWithdraw,
  postApiV1VoteWithdraw,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantQvReadResponse,
  PostApiV1PrioritizationQvSaveData,
} from "./generated/types.gen.js";
import { boundedBallotRequest } from "./write-recovery.js";

export type QvSession = PostApiV1ConversationParticipantQvReadResponse;
type Allocation =
  PostApiV1PrioritizationQvSaveData["body"]["allocations"][number];
export interface QvDraft {
  revision: number;
  statementSetRevision: number;
  allocations: readonly Allocation[];
}
export interface QvEdits {
  draft?: QvDraft;
  pending?: { commandId: string; action: "save" | "replace" | "withdraw" };
}

export function qvRows({
  ballot,
  allocations,
}: {
  ballot: QvSession;
  allocations: readonly Allocation[] | undefined;
}): QvAllocationRow[] {
  const byId = new Map(allocations?.map((item) => [item.itemId, item]));
  return ballot.items.flatMap(({ slugId, displayContent }) => {
    if (displayContent.status !== "available") return [];
    const allocation = byId.get(slugId);
    return [
      {
        id: slugId,
        content: displayContent.content.content,
        votes:
          allocation?.sourceVersion === displayContent.sourceVersion
            ? allocation.votes
            : 0,
      },
    ];
  });
}

export function qvDraft({
  ballot,
  rows,
}: {
  ballot: QvSession;
  rows: readonly QvAllocationRow[];
}): QvDraft {
  const votes = new Map(rows.map((row) => [row.id, row.votes]));
  return {
    revision: ballot.response.revision,
    statementSetRevision: ballot.statementSetRevision,
    allocations: ballot.items.flatMap(({ slugId, displayContent }) => {
      const value = votes.get(slugId);
      return value
        ? [
            {
              itemId: slugId,
              sourceVersion: displayContent.sourceVersion,
              votes: value,
            },
          ]
        : [];
    }),
  };
}

interface Scope {
  client: Client;
  conversationSlugId: string;
  locale: Locale;
  signal: AbortSignal;
}

export async function readQvBallot({
  client,
  conversationSlugId,
  locale,
  signal,
  commandId,
}: Scope & { commandId?: string }) {
  const { data } = await boundedBallotRequest({
    signal,
    request: (signal) =>
      postApiV1ConversationParticipantQvRead({
        client,
        signal,
        body: { conversationSlugId, commandId },
        headers: apiLanguageHeaders(locale),
        cache: "no-store",
        throwOnError: true,
      }),
  });
  return data;
}

export function writeQvBallot({
  client,
  conversationSlugId,
  locale,
  signal,
  commandId,
  ballot,
  draft,
  closeEpoch,
}: Scope & {
  commandId: string;
  ballot: QvSession;
  draft: QvDraft | undefined;
  closeEpoch: string | undefined;
}) {
  const expectedViewerId = ballot.viewerId;
  const qvCommand = {
    commandId,
    expectedResponseRevision: ballot.response.revision,
  };
  const body = { conversationSlugId, expectedViewerId, ...qvCommand };
  return boundedBallotRequest({
    signal,
    request: async (signal) => {
      const options = {
        client,
        signal,
        headers: apiLanguageHeaders(locale),
        throwOnError: true,
      } satisfies {
        client: Client;
        signal: AbortSignal;
        headers: HeadersInit;
        throwOnError: true;
      };
      if (ballot.isClosed) {
        if (!closeEpoch || !expectedViewerId || draft)
          throw new Error("Missing withdrawal authorization");
        await postApiV1VoteWithdraw({
          ...options,
          body: { conversationSlugId, expectedViewerId, closeEpoch, qvCommand },
        });
        return;
      }
      const result = draft
        ? await postApiV1PrioritizationQvSave({
            ...options,
            body: {
              ...body,
              expectedStatementSetRevision: draft.statementSetRevision,
              allocations: [...draft.allocations],
            },
          })
        : await postApiV1PrioritizationQvWithdraw({ ...options, body });
      return result.data;
    },
  });
}
