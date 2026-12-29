import type { Locale } from "#lib/paraglide/runtime.js";

import { isUncertainWrite } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1VoteCast } from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantMappingVotesResponse,
  PostApiV1VoteCastResponse,
} from "./generated/types.gen.js";
import { readPersistedMappingVotes } from "./mapping-vote.js";
import { boundedBallotRequest } from "./write-recovery.js";

type SavedVote = PostApiV1ConversationParticipantMappingVotesResponse[number];

interface MappingChoice {
  opinionSlugId: string;
  sourceVersion: string;
  choice: SavedVote["votingAction"] | undefined;
}

interface Receipt extends MappingChoice {
  phase: "buffered" | "checking" | "unconfirmed" | "confirmed";
  recordedAt: number;
  awaitingVote: MappingChoice["choice"];
}

function matches({
  receipt,
  saved,
}: {
  receipt: Receipt;
  saved: SavedVote | undefined;
}) {
  return receipt.choice === undefined
    ? saved === undefined && receipt.awaitingVote === undefined
    : saved?.sourceVersion === receipt.sourceVersion &&
        saved.votingAction === receipt.choice;
}

export type BallotUpdate =
  (MappingChoice & { phase: "admitting" | "sending" }) | Receipt;

export function mappingProgress({
  snapshot,
  savedChoice,
  changes,
}: {
  snapshot:
    | {
        totalCount: number;
        votedCount: number;
        requested: ReadonlySet<string>;
        startedAt: number;
      }
    | undefined
    | null;
  savedChoice: (slug: string) => MappingChoice["choice"];
  changes: ReadonlyMap<string, BallotUpdate>;
}) {
  if (!snapshot?.totalCount) return undefined;
  const { totalCount } = snapshot;
  let votedCount = snapshot.votedCount;
  for (const [slug, update] of changes) {
    if (update.phase === "unconfirmed" || update.phase === "checking") continue;
    if (
      update.phase === "confirmed" &&
      update.recordedAt <= snapshot.startedAt &&
      !snapshot.requested.has(slug)
    )
      continue;
    votedCount +=
      Number(update.choice !== undefined) -
      Number(savedChoice(slug) !== undefined);
  }
  return votedCount < 0 || votedCount > totalCount
    ? undefined
    : { votedCount, totalCount };
}

type Denial = Extract<PostApiV1VoteCastResponse, { success: false }>;

interface Intent extends MappingChoice {
  optimistic: boolean;
  admit: (input: {
    onpresent: () => boolean;
    previous: BallotUpdate | undefined;
  }) => Promise<boolean>;
  reject: (result: {
    superseded: boolean;
    denial?: Denial;
    error?: unknown;
  }) => void;
  identify: () => Promise<boolean>;
}

export function createMappingBallot({
  client,
  conversationSlugId,
  locale,
  update,
  onDenied,
  reportError,
}: {
  client: Client;
  conversationSlugId: string;
  locale: Locale;
  update: (slug: string, value: BallotUpdate | undefined) => void;
  onDenied: () => void;
  reportError: (error: unknown) => void;
}) {
  const sessionId = crypto.randomUUID();
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const stopped = () => signal.aborted;
  let sequence = 0;
  const pending = new Map<string, Intent>();
  const running = new Set<string>();
  const retired = new Set<string>();
  const receipts = new Map<string, Receipt>();
  const checks = new Map<string, number>();
  let admitting = false;
  let checking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function display(slug: string) {
    if (signal.aborted || running.has(slug) || pending.has(slug)) return;
    update(slug, receipts.get(slug));
  }

  function observePriorVote({
    receipt,
    saved,
  }: {
    receipt: Receipt;
    saved: SavedVote | undefined;
  }) {
    if (
      !receipt.awaitingVote ||
      saved?.sourceVersion !== receipt.sourceVersion ||
      saved.votingAction !== receipt.awaitingVote
    )
      return receipt;
    const observed = {
      ...receipt,
      awaitingVote: undefined,
      recordedAt: performance.now(),
    };
    receipts.set(receipt.opinionSlugId, observed);
    return observed;
  }

  function schedule(delay: number) {
    if (signal.aborted || timer !== undefined || checking || !checks.size)
      return;
    timer = setTimeout(() => {
      timer = undefined;
      void reconcile();
    }, delay);
  }

  async function reconcile() {
    if (stopped() || checking || !checks.size) return;
    checking = true;
    const batch = [...checks.keys()].slice(0, 100);
    const snapshot = new Map(batch.map((slug) => [slug, receipts.get(slug)]));
    try {
      const votes = await boundedBallotRequest({
        signal,
        request: (signal) =>
          readPersistedMappingVotes({
            client,
            conversationSlugId,
            opinionSlugIds: batch,
            signal,
          }),
      });
      if (signal.aborted) return;
      if (votes === null) {
        onDenied();
        return;
      }
      for (const slug of batch) {
        const receipt = snapshot.get(slug);
        if (!receipt || receipt !== receipts.get(slug)) continue;
        const saved = votes.find((vote) => vote.opinionSlugId === slug);
        if (matches({ receipt, saved })) {
          checks.delete(slug);
          receipts.set(slug, {
            ...receipt,
            phase: "confirmed",
            recordedAt: performance.now(),
          });
        } else {
          const observed = observePriorVote({ receipt, saved });
          const remaining = checks.get(slug) ?? 0;
          if (remaining > 1) checks.set(slug, remaining - 1);
          else {
            checks.delete(slug);
            receipts.set(slug, { ...observed, phase: "unconfirmed" });
          }
        }
        display(slug);
      }
    } catch (error) {
      if (signal.aborted) return;
      reportError(error);
      for (const slug of batch) {
        const receipt = snapshot.get(slug);
        if (!receipt || receipt !== receipts.get(slug)) continue;
        checks.delete(slug);
        receipts.set(slug, { ...receipt, phase: "unconfirmed" });
        display(slug);
      }
    } finally {
      checking = false;
      schedule(1600);
    }
  }

  async function send(intent: Intent) {
    const { opinionSlugId, sourceVersion, choice } = intent;
    function reject(reason: { denial: Denial } | { error: unknown }) {
      const superseded = pending.has(opinionSlugId);
      intent.reject({ superseded, ...reason });
    }
    let accepted = false;
    try {
      const { data } = await boundedBallotRequest({
        signal,
        request: (signal) =>
          postApiV1VoteCast({
            client,
            signal,
            throwOnError: true,
            headers: apiLanguageHeaders(locale),
            body: {
              opinionSlugId,
              sourceVersion,
              chosenOption: choice ?? "cancel",
              clientAction: { sessionId, sequence: ++sequence },
            },
          }),
      });
      if (signal.aborted || retired.has(opinionSlugId)) return;
      if (!data.success) {
        reject({ denial: data });
        return;
      }
      accepted = true;
    } catch (error) {
      if (signal.aborted || retired.has(opinionSlugId)) return;
      reportError(error);
      if (!isUncertainWrite(error)) {
        reject({ error });
        return;
      }
    }
    let identified = false;
    try {
      identified = await intent.identify();
    } catch (error) {
      if (!stopped()) reportError(error);
    }
    if (stopped() || retired.has(opinionSlugId)) return;
    const prior = receipts.get(opinionSlugId);
    receipts.set(opinionSlugId, {
      recordedAt: performance.now(),
      awaitingVote:
        !accepted && !choice && prior?.phase !== "confirmed"
          ? prior?.choice
          : undefined,
      opinionSlugId,
      sourceVersion,
      choice,
      phase: !identified ? "unconfirmed" : accepted ? "buffered" : "checking",
    });
    if (identified) {
      checks.set(opinionSlugId, 5);
      schedule(accepted ? 1100 : 0);
    }
  }

  async function run(intent: Intent) {
    const slug = intent.opinionSlugId;
    running.add(slug);
    try {
      let ready = false;
      try {
        ready = await intent.admit({
          previous: receipts.get(slug),
          onpresent() {
            if (stopped() || retired.has(slug) || pending.has(slug))
              return false;
            update(slug, receipts.get(slug));
            return true;
          },
        });
      } catch (error) {
        if (!signal.aborted && !retired.has(slug)) {
          reportError(error);
          intent.reject({ superseded: pending.has(slug), error });
        }
      } finally {
        admitting = false;
      }
      if (!ready || signal.aborted || pending.has(slug) || retired.has(slug))
        return;
      update(slug, {
        opinionSlugId: slug,
        sourceVersion: intent.sourceVersion,
        choice: intent.choice,
        phase: "sending",
      });
      void drain();
      await send(intent);
    } finally {
      running.delete(slug);
      retired.delete(slug);
      display(slug);
      void drain();
    }
  }

  async function drain() {
    if (signal.aborted || admitting || running.size >= 4) return;
    for (const [slug, intent] of pending) {
      if (running.has(slug)) continue;
      pending.delete(slug);
      admitting = true;
      await run(intent);
      break;
    }
  }

  return {
    retire(slug: string) {
      pending.delete(slug);
      checks.delete(slug);
      receipts.delete(slug);
      if (running.has(slug)) retired.add(slug);
      update(slug, undefined);
    },
    observeHistory({
      persisted,
      requested,
      startedAt,
    }: {
      persisted: ReadonlyMap<string, SavedVote>;
      requested: ReadonlySet<string>;
      startedAt: number;
    }) {
      for (const slug of requested) {
        const receipt = receipts.get(slug);
        if (!receipt || startedAt <= receipt.recordedAt) continue;
        const vote = persisted.get(slug);
        if (
          receipt.phase !== "confirmed" &&
          !matches({ receipt, saved: vote })
        ) {
          observePriorVote({ receipt, saved: vote });
          continue;
        }
        checks.delete(slug);
        receipts.delete(slug);
        display(slug);
      }
    },
    choose(intent: Intent) {
      const { opinionSlugId, sourceVersion, choice } = intent;
      pending.set(opinionSlugId, intent);
      if (!choice || intent.optimistic || running.has(opinionSlugId))
        update(opinionSlugId, {
          opinionSlugId,
          sourceVersion,
          choice,
          phase: "admitting",
        });
      void drain();
    },
    check(slug: string) {
      if (receipts.has(slug)) checks.set(slug, 1);
      return reconcile();
    },
    stop() {
      lifetime.abort();
      clearTimeout(timer);
      pending.clear();
    },
  };
}
