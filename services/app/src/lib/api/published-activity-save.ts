import type {
  PublishedChange,
  PublishedMethod,
} from "$logic/agora/published-activity-review.js";

import { Dto } from "../../../../shared/src/types/dto.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementActivityOutcome,
  postApiV1ConversationManagementActivitySave,
} from "./generated/sdk.gen.js";
import { boundedBallotRequest, confirmWrite } from "./write-recovery.js";

export type PublishedReceipt = ReturnType<
  typeof Dto.publishedActivitySaveOutcome.parse
>;

export async function confirmPublishedActivitySave({
  client,
  receipt,
  changes,
  signal,
  onReadError,
}: {
  client: Client;
  receipt: PublishedReceipt;
  changes?: PublishedChange & {
    method: PublishedMethod;
    closeSourceConversationSlugId?: string;
  };
  signal: AbortSignal;
  onReadError: (error: unknown) => void;
}) {
  const body =
    changes && Dto.savePublishedActivity.parse({ ...changes, ...receipt });
  return await confirmWrite({
    signal,
    onReadError,
    write: body
      ? () =>
          boundedBallotRequest({
            signal,
            request: (signal) =>
              postApiV1ConversationManagementActivitySave({
                client,
                signal,
                body,
                throwOnError: true,
              }),
          })
      : undefined,
    read: async () => {
      const { data } = await boundedBallotRequest({
        signal,
        request: (signal) =>
          postApiV1ConversationManagementActivityOutcome({
            client,
            signal,
            body: receipt,
            cache: "no-store",
            throwOnError: true,
          }),
      });
      return data.saved;
    },
  });
}
