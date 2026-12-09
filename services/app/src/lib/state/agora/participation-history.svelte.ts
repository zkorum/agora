import { getAbortSignal } from "svelte";
import { createSubscriber } from "svelte/reactivity";

import {
  createLocalParticipationHistory,
  type HistoryVisit,
  nextHistoryExpiry,
  type ParticipationHistoryEntry,
  withHistoryExamples,
} from "./local-participation-history.js";

type HistoryOwner =
  | { kind: "signed-in" | "guest"; userId: string }
  | "visitor"
  | "signed-out"
  | undefined;

export function createParticipationHistory({
  account,
  historyExamples,
}: {
  account: () => HistoryOwner;
  historyExamples: () => readonly ParticipationHistoryEntry[] | undefined;
}) {
  const identity = $derived(account());
  const cache = $derived.by(() => {
    const owner = identity;
    const key =
      typeof owner === "object" && owner.kind === "signed-in"
        ? `agora:participation-history:v1:${owner.userId}`
        : undefined;
    return { owner, key, history: createLocalParticipationHistory(key) };
  });
  const current = $derived.by(() => {
    const { owner, key, history } = cache;
    const examples =
      historyExamples()?.map((entry) => ({
        ...entry,
        participated:
          typeof owner === "object" &&
          owner.kind === "signed-in" &&
          entry.participated,
      })) ?? [];
    const lifetime = getAbortSignal();
    let visits: readonly ParticipationHistoryEntry[] | undefined;
    let local: readonly ParticipationHistoryEntry[] = [];
    let changed: (() => void) | undefined;
    function sync(input?: Parameters<typeof history.update>[0]) {
      if (owner !== identity || lifetime.aborted) return;
      const next = history.update(input);
      const expiry = nextHistoryExpiry(local);
      if (visits !== next || (expiry !== undefined && expiry <= Date.now())) {
        visits = next;
        local = withHistoryExamples({ visits, examples });
        changed?.();
      }
    }
    // Observe storage and the retention deadline only while History is shown.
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
      function storage(event: StorageEvent) {
        if (event.key !== key && event.key !== null) return;
        try {
          if (event.storageArea !== window.localStorage) return;
        } catch {
          // Storage access can be revoked while an event is queued.
          return;
        }
        sync({ cleared: event.newValue === null });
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
      if (key !== undefined) window.addEventListener("storage", storage);
      window.addEventListener("pageshow", resume);
      document.addEventListener("visibilitychange", visibility);
      return () => {
        changed = undefined;
        window.clearTimeout(timer);
        window.removeEventListener("storage", storage);
        window.removeEventListener("pageshow", resume);
        document.removeEventListener("visibilitychange", visibility);
      };
    });
    return {
      get entries() {
        if (owner !== identity || lifetime.aborted) return [];
        subscribe();
        if (!changed) sync();
        return local;
      },
      record(visit: HistoryVisit) {
        if (owner) sync({ visit });
      },
    };
  });
  return {
    get current() {
      return current;
    },
  };
}
