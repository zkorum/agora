import { getAbortSignal, untrack } from "svelte";
import { createSubscriber, SvelteMap } from "svelte/reactivity";

import { onNavigate } from "$app/navigation";

import {
  createLocalParticipationHistory,
  nextHistoryExpiry,
  type ParticipationHistoryEntry,
  type ProjectInvitationVisit,
  type StandaloneConversationVisit,
} from "./local-participation-history.js";
import { createParticipantDestinations } from "./participant-destinations.js";

// Query scopes identify a tab-local History lifetime, not a user or address.
let nextMatchScope = 0;

function createGuestHistory() {
  return {
    scope: ++nextMatchScope,
    history: createLocalParticipationHistory(),
  };
}

type HistoryOwner =
  | { kind: "signed-in" | "guest"; userId: string }
  | { kind: "visitor" | "signed-out"; workspace: object }
  | undefined;

// Session discovery may remount the workspace. Its first confirmed guest can
// still use invitations visited in this tab while that discovery was pending.
export function createParticipationHistoryScope({
  account,
  identityPending,
}: {
  account: () => HistoryOwner;
  identityPending: () => boolean;
}) {
  // A retry can change query status without changing the owner of the open page.
  const restoring = $derived(identityPending());
  const identity = $derived(restoring ? "restoring" : account());
  let startupGuest =
    typeof window === "undefined" ? undefined : createGuestHistory();
  let openingScope = startupGuest?.scope;
  let initial = true;
  let openingAccount: string | undefined;
  let confirmedGuest:
    (ReturnType<typeof createGuestHistory> & { userId?: string }) | undefined;
  // A refreshed public address can display another project without navigation.
  // Activities and invitation links have one fixed destination per navigation.
  let recorded: (string | undefined)[] = [];
  const cache = $derived.by(() => {
    const owner = identity;
    const key =
      typeof owner === "object" && owner.kind === "signed-in"
        ? owner.userId
        : undefined;
    const guestId =
      typeof owner === "object" && owner.kind === "guest"
        ? owner.userId
        : undefined;
    // A visitor can establish a guest identity in place. A different known
    // guest (including one discovered on resume) needs a fresh lifetime.
    const previous =
      confirmedGuest?.userId === undefined || confirmedGuest.userId === guestId
        ? confirmedGuest
        : undefined;
    const guest =
      typeof window !== "undefined" && owner !== undefined && key === undefined
        ? (startupGuest ??
          previous ??
          (owner === "restoring" ? undefined : createGuestHistory()))
        : undefined;
    return {
      owner,
      key,
      guestId,
      matchScope: guest?.scope,
      // The workspace remounts on activity navigation. Keep private view
      // state with the opening identity; Kit persists only an opaque key.
      views: new SvelteMap<string, HistoryView>(),
      destinations: createParticipantDestinations(),
      claimVisit(projectIdentity: string | undefined) {
        if (
          recorded.includes(projectIdentity) ||
          (key !== undefined
            ? key !== openingAccount
            : guest?.scope !== openingScope)
        )
          return false;
        recorded.push(projectIdentity);
        return true;
      },
      get visitScope() {
        return guest?.scope === openingScope ? openingScope : undefined;
      },
      history: guest?.history ?? createLocalParticipationHistory(),
    };
  });
  // An account change remounts the workspace, but only navigation opens a
  // new activity or project. Keep the opening identity across that remount.
  onNavigate(({ from, to }) => {
    if (
      from?.route.id !== to?.route.id ||
      from?.params?.projectAddress !== to?.params?.projectAddress ||
      from?.params?.conversationSlugId !== to?.params?.conversationSlugId
    ) {
      openingScope = cache.matchScope;
      openingAccount = cache.key;
      recorded = [];
    }
  });
  $effect(() => {
    if (cache.owner === "restoring" || !cache.owner) return;
    if (initial) {
      initial = false;
      openingAccount = cache.key;
      if (cache.key !== undefined) recorded = [];
    }
    confirmedGuest =
      cache.key === undefined && cache.matchScope !== undefined
        ? {
            scope: cache.matchScope,
            history: cache.history,
            userId: cache.guestId,
          }
        : undefined;
    startupGuest = undefined;
  });
  return () => cache;
}

interface HistoryView {
  query: string | undefined;
  filter: "all" | "visited" | "participated";
  pages: number;
  top: number;
  href?: string;
}

export function createParticipationHistory({
  scope,
}: {
  scope: ReturnType<typeof createParticipationHistoryScope>;
}) {
  const current = $derived.by(() => {
    const active = scope();
    const { owner, matchScope, history, views } = active;
    const lifetime = getAbortSignal();
    let visits: readonly ParticipationHistoryEntry[] | undefined;
    let local: readonly ParticipationHistoryEntry[] = [];
    let changed: (() => void) | undefined;
    function sync(input?: Parameters<typeof history.update>[0]) {
      if (active !== scope() || lifetime.aborted) return;
      const next = history.update(input);
      const expiry = nextHistoryExpiry(local);
      if (visits !== next || (expiry !== undefined && expiry <= Date.now())) {
        visits = next;
        local = visits;
        changed?.();
      }
    }
    // Observe the retention deadline only while History is shown.
    const subscribe = createSubscriber((invalidate) => {
      let timer: number | undefined;
      function schedule() {
        window.clearTimeout(timer);
        const deadline = nextHistoryExpiry(local);
        if (deadline === undefined) return;
        // The 30-day window exceeds the maximum delay of a browser timer.
        timer = window.setTimeout(
          () => {
            if (Date.now() < deadline) schedule();
            else sync();
          },
          Math.min(2_147_483_647, Math.max(0, deadline - Date.now())),
        );
      }
      const resume = () => {
        sync();
      };
      const visibility = () => {
        if (document.visibilityState === "visible") resume();
      };
      sync();
      schedule();
      changed = () => {
        schedule();
        invalidate();
      };
      window.addEventListener("pageshow", resume);
      document.addEventListener("visibilitychange", visibility);
      return () => {
        changed = undefined;
        window.clearTimeout(timer);
        window.removeEventListener("pageshow", resume);
        document.removeEventListener("visibilitychange", visibility);
      };
    });
    return {
      destinations: active.destinations,
      rememberView({ key, view }: { key: string; view: HistoryView }) {
        views.set(key, view);
      },
      previousView(key: string) {
        return views.get(key);
      },
      get matchScope() {
        return owner === "restoring" ? undefined : matchScope;
      },
      get visitScope() {
        return active.visitScope;
      },
      get entries() {
        if (active !== scope() || lifetime.aborted) return [];
        subscribe();
        if (!changed) sync();
        return local;
      },
      claimAccountVisit(projectIdentity: string | undefined) {
        return (
          active === scope() &&
          active.key !== undefined &&
          active.claimVisit(projectIdentity)
        );
      },
      recordStandalone(visit: StandaloneConversationVisit) {
        if (matchScope !== undefined && active.claimVisit(undefined))
          sync({ visit });
      },
      recordProjectInvitation(visit: ProjectInvitationVisit) {
        if (
          matchScope !== undefined &&
          active.claimVisit(visit.projectIdentity)
        )
          sync({ visit });
      },
      denyProjectInvitation(projectInvitationAddress: string) {
        if (matchScope !== undefined)
          sync({ deniedProjectInvitationAddress: projectInvitationAddress });
      },
    };
  });
  return {
    get current() {
      return current;
    },
  };
}

type ParticipationHistory = ReturnType<
  typeof createParticipationHistory
>["current"];

/** A rendered page belongs to its opening guest, including during initial
 * session discovery. Leaving it open across a sign-in isn't a second visit. */
export function createGuestVisitRecorder(history: () => ParticipationHistory) {
  const openedUnder = untrack(() => history().visitScope);
  return (record: (current: ParticipationHistory) => void) => {
    const current = history();
    if (openedUnder !== undefined && openedUnder === current.visitScope)
      untrack(() => {
        record(current);
      });
  };
}
