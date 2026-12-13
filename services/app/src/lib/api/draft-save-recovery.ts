import { ApiRequestError } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationDraftSaveOutcome } from "./generated/sdk.gen.js";
import { boundedBallotRequest, confirmWrite } from "./write-recovery.js";

/** Reuse the attempt ID for Check again, even if a collaborator has since
 * changed the same fields. A fresh draft describes the present, not the save. */
export async function confirmDraftSave({
  client,
  draftSlugId,
  saveId,
  expectedRevision,
  write,
  signal = new AbortController().signal,
  onReadError,
}: {
  client: Client;
  draftSlugId: string;
  saveId: string;
  expectedRevision: number;
  write?: () => Promise<unknown>;
  signal?: AbortSignal;
  onReadError: (error: unknown) => void;
}) {
  return await confirmWrite({
    write,
    signal,
    onReadError,
    read: async () => {
      const { data } = await boundedBallotRequest({
        signal,
        request: (signal) =>
          postApiV1ConversationDraftSaveOutcome({
            client,
            signal,
            body: { draftSlugId, saveId },
            cache: "no-store",
            throwOnError: true,
          }),
      });
      if (!data.saved) return false;
      if (data.revision !== expectedRevision + 1)
        throw new ApiRequestError({ kind: "invalid-response" });
      return true;
    },
  });
}
