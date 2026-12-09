import { createContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

import {
  clearStatementDrafts,
  type StatementDraftOwner,
} from "$state/agora/participant-statement-draft.js";

type Identity = StatementDraftOwner | "pending" | "unavailable" | "changed";
interface Session {
  readonly identity: Identity | "cleanup-failed";
}
const [getStatementDraftSession, setStatementDraftSession] =
  createContext<Session>();
export { getStatementDraftSession };

export function provideStatementDraftSession(session: {
  identity: () => Identity;
}) {
  const identity = $derived(session.identity());
  let previousUserId: string | undefined;
  // Only an uncleared namespace is isolated; other owners can still compose.
  const failed = new SvelteSet<string | undefined>();
  setStatementDraftSession({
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
