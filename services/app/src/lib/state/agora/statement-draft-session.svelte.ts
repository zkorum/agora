import { createContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

import {
  clearStatementDrafts,
  type MergedStatementDraft,
  mergeStatementDrafts,
  readStatementDrafts,
  type StatementDraftOwner,
} from "$state/agora/participant-statement-draft.js";

type Identity = StatementDraftOwner | "pending" | "unavailable" | "changed";
type MergeListener = (draft: MergedStatementDraft) => void;
interface Session {
  readonly identity: Identity | "cleanup-failed";
  readonly guestUserId: string | undefined;
  onMerge: (listener: MergeListener) => () => void;
  captureMerge: () =>
    ((transfer: { guestUserId: string; userId: string }) => void) | undefined;
}
const [getStatementDraftSession, setStatementDraftSession] =
  createContext<Session>();
export { getStatementDraftSession };

export function provideStatementDraftSession(session: {
  identity: () => Identity;
  guestUserId: () => string | undefined;
  signedInUserId: () => string | undefined;
  captureGathering: () => () => void;
}) {
  const identity = $derived(session.identity());
  const listeners = new SvelteSet<MergeListener>();
  let previousUserId: string | undefined;
  // Only an uncleared namespace is isolated; other owners can still compose.
  const failed = new SvelteSet<string | undefined>();
  setStatementDraftSession({
    get guestUserId() {
      return session.guestUserId();
    },
    onMerge(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    captureMerge() {
      const guestUserId = session.guestUserId();
      if (!guestUserId || guestUserId !== previousUserId) return;
      const restoreGathering = session.captureGathering();
      let captured: ReadonlyMap<string, string> | undefined;
      try {
        captured = readStatementDrafts(guestUserId);
      } catch {
        // Storage is optional. Cleanup will report an inaccessible namespace.
      }
      return (transfer) => {
        if (
          transfer.guestUserId !== guestUserId ||
          transfer.userId === guestUserId ||
          transfer.userId !== session.signedInUserId()
        )
          return;
        restoreGathering();
        if (captured)
          mergeStatementDrafts({
            ...transfer,
            captured,
            onCopy(draft) {
              for (const listener of listeners) listener(draft);
            },
          });
      };
    },
    get identity() {
      if (typeof identity === "string") return identity;
      return failed.has(identity.kind === "user" ? identity.userId : undefined)
        ? "cleanup-failed"
        : identity;
    },
  });

  function remove(userId: string | undefined) {
    try {
      clearStatementDrafts(
        userId === undefined ? { kind: "visitor" } : { kind: "user", userId },
      );
      failed.delete(userId);
    } catch {
      failed.add(userId);
    }
  }

  function retireUser() {
    if (previousUserId === undefined) return;
    remove(previousUserId);
    previousUserId = undefined;
  }

  function retirePreviousIdentity() {
    // A refresh/reset without a confirmed identity isn't a logout.
    if (identity === "pending" || identity === "unavailable") return;
    if (identity === "changed") {
      retireUser();
      remove(undefined);
      return;
    }
    const userId = identity.kind === "user" ? identity.userId : undefined;
    if (userId === previousUserId) return;
    retireUser();
    if (userId !== undefined) {
      // A later logout must not revive another visitor's tab-local text.
      remove(undefined);
    }
    previousUserId = userId;
  }
  $effect(retirePreviousIdentity);

  return {
    retireUser,
    get cleanupFailed() {
      return failed.size !== 0;
    },
    retryCleanup: () => {
      for (const owner of failed) remove(owner);
    },
  };
}
