import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { draftQuery, type DraftRead } from "./draft-cache.js";
import {
  postApiV1ConversationDraftComparisonsResolve,
  postApiV1ConversationDraftQvResolve,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationDraftComparisonsResolveResponse,
  PostApiV1ConversationDraftQvResolveResponse,
} from "./generated/types.gen.js";

export const prioritizingDraftKey = "prioritizing-draft";
export type PrioritizingDraft = Extract<
  | PostApiV1ConversationDraftComparisonsResolveResponse
  | PostApiV1ConversationDraftQvResolveResponse,
  { kind: "draft" }
>;

// A method mismatch also resolves as unavailable. Only retire local work if
// neither endpoint owns the bookmark. The persisted snapshot (not the staged
// radio selection) decides which endpoint is read first.
export function prioritizingDraftQuery({
  scope,
  initial = "comparisons",
  confirmedDestination,
}: {
  scope: DraftRead;
  initial?: "comparisons" | "qv";
  confirmedDestination?: () => "comparisons" | "qv" | undefined;
}) {
  return draftQuery({
    key: prioritizingDraftKey,
    scope,
    async resolve(options, previous) {
      const destination = confirmedDestination?.();
      const qv = destination
        ? destination === "qv"
        : previous?.kind === "draft"
          ? "allowOpposition" in previous.draft.change
          : initial === "qv";
      const result = qv
        ? await postApiV1ConversationDraftQvResolve(options)
        : await postApiV1ConversationDraftComparisonsResolve(options);
      if (result.data.kind !== "unavailable") return result;
      throwIfAborted(options.signal);
      return qv
        ? await postApiV1ConversationDraftComparisonsResolve(options)
        : await postApiV1ConversationDraftQvResolve(options);
    },
  });
}
