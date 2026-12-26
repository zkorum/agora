import { createContext, onDestroy } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import type { TranslationOutcome } from "#lib/api/participant-translation.js";
import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
import type { ParticipantOwner } from "$state/agora/workspace-projects.svelte.js";

import type { OpinionGroupDescriptionAttempt } from "../../../../../shared/src/opinionGroupDescriptions.js";

const capacity = 4;
type Result = TranslationOutcome | { kind: "available" };

interface Ticket {
  challenge: boolean;
  grant: (allowed: boolean) => void;
}

const [getTranslationRequests, setTranslationRequests] =
  createContext<ReturnType<typeof createRequests>>();
export { getTranslationRequests };

export function provideTranslationRequests(
  getOwner: () => ParticipantOwner | undefined,
) {
  setTranslationRequests(createRequests(getOwner));
}

// Reader requests pass through this gate. A widget reserves a slot
// so its token goes straight to the request, never into a queue or cache.
function createRequests(getOwner: () => ParticipantOwner | undefined) {
  const queue = new SvelteSet<Ticket>();
  const descriptionAttempts = $derived(
    getOwner() && new SvelteMap<string, OpinionGroupDescriptionAttempt>(),
  );
  let active = 0;
  let verifying = false;
  let disposed = false;
  let spokenLanguageRevision = $state(0);
  let limit = $state.raw<{ owner: ParticipantOwner; until: number }>();
  let timer: number | undefined;

  function retryAt() {
    if (limit && limit.owner === getOwner()) return limit.until;
  }

  function drain() {
    for (const ticket of queue) {
      if (active >= capacity) return;
      if (ticket.challenge && verifying) continue;
      active++;
      if (ticket.challenge) verifying = true;
      ticket.grant(true);
    }
  }

  function discardQueue() {
    for (const ticket of queue) ticket.grant(false);
  }

  function expire() {
    if (!limit) return;
    const remaining = limit.until - Date.now();
    if (remaining <= 0) limit = undefined;
    else timer = window.setTimeout(expire, Math.min(remaining, 2_147_483_647));
  }

  onDestroy(() => {
    disposed = true;
    discardQueue();
    clearTimeout(timer);
  });

  async function run<T extends Result>({
    challenge,
    signal,
    send,
  }: {
    challenge: boolean;
    signal: AbortSignal;
    send: (admitted: () => boolean) => Promise<T | undefined>;
  }) {
    const owner = getOwner();
    function current() {
      return !disposed && owner === getOwner();
    }
    function allowedToStart() {
      return current() && !signal.aborted && !retryAt();
    }
    if (!owner || !allowedToStart()) return;
    const allowed = await new Promise<boolean>((resolve) => {
      function cancel() {
        ticket.grant(false);
      }
      const ticket: Ticket = {
        challenge,
        grant(granted) {
          queue.delete(ticket);
          signal.removeEventListener("abort", cancel);
          resolve(granted);
        },
      };
      signal.addEventListener("abort", cancel);
      queue.add(ticket);
      drain();
    });
    if (!allowed) return;
    try {
      if (!allowedToStart()) return;
      const outcome = await send(allowedToStart);
      if (!current()) return;
      if (typeof outcome === "object" && outcome.kind === "limited") {
        // A 429 rejects queued intentions too. Expiry only re-enables buttons.
        limit = { owner, until: Math.max(retryAt() ?? 0, outcome.retryAt) };
        discardQueue();
        window.clearTimeout(timer);
        expire();
        return;
      }
      return outcome;
    } finally {
      active--;
      if (challenge) verifying = false;
      drain();
    }
  }

  // Only an explicit 428 can continue the same submission with a fresh token.
  // Neither queueing nor resolving the widget can outlive the reading.
  async function request<T extends Result>({
    signal,
    current,
    verification,
    send,
  }: {
    signal: AbortSignal;
    current: () => boolean;
    verification?: {
      target: { challenge?: (token: string) => void };
      trigger: HTMLButtonElement | null;
    };
    send: (token?: string) => Promise<T | undefined>;
  }) {
    const outcome = await run({
      challenge: false,
      signal,
      send: async () => (current() ? await send() : undefined),
    });
    if (
      outcome !== "challenge" ||
      !verification ||
      !turnstileSiteKey ||
      !current()
    )
      return outcome;
    const { target, trigger } = verification;
    return await run({
      challenge: true,
      signal,
      async send(admitted) {
        if (!current()) return;
        const token = await new Promise<string | undefined>((resolve) => {
          target.challenge = resolve;
          signal.addEventListener(
            "abort",
            () => {
              resolve(undefined);
            },
            {
              once: true,
            },
          );
        });
        target.challenge = undefined;
        if (!token || !admitted() || !current()) return;
        if (trigger?.parentElement?.contains(document.activeElement))
          trigger.focus({ preventScroll: true });
        return await send(token);
      },
    });
  }

  return {
    request,
    get descriptionAttempts() {
      return descriptionAttempts;
    },
    get spokenLanguageRevision() {
      return spokenLanguageRevision;
    },
    notifySpokenLanguagesChanged(userId: string) {
      const owner = getOwner();
      if (owner?.accountStatus === "signed-in" && owner.userId === userId)
        spokenLanguageRevision++;
    },
    get owner() {
      return getOwner();
    },
    get retryAt() {
      return retryAt();
    },
  };
}
