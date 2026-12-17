import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationDraftSaveOutcome } from "./generated/sdk.gen.js";
import type { PostApiV1ConversationDraftSettingsSaveData } from "./generated/types.gen.js";
import { boundedBallotRequest, confirmWrite } from "./write-recovery.js";

export type DraftSaveReceipt = Pick<
  PostApiV1ConversationDraftSettingsSaveData["body"],
  "draftSlugId" | "saveId" | "expectedRevision"
>;

export function isDraftAccessDenied(error: unknown) {
  return hasHttpStatus(error, [401, 403, 404]);
}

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
}: DraftSaveReceipt & {
  client: Client;
  write?: () => Promise<unknown>;
  signal?: AbortSignal;
  onReadError: (error: unknown) => void;
}) {
  return await confirmWrite({
    write,
    signal,
    onReadError(error) {
      // The primary checks authorization with the receipt. Treat denial like
      // a rejected save so the editor retires its cached document immediately.
      if (isDraftAccessDenied(error)) throw error;
      onReadError(error);
    },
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
