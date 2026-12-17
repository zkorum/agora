import { SvelteMap } from "svelte/reactivity";

import * as m from "#lib/paraglide/messages.js";
import type { OpinionVoteBreakdown } from "$ui/agora/view-types.js";

import type { ModerationOpinion, OpinionMove } from "./opinion-moderation.js";

/** Per-activity examples. Authored seeds are saved through the workspace editor. */
export function createSampleOpinionReview({
  prioritizing = false,
}: {
  prioritizing?: boolean;
} = {}) {
  function votes({
    agree,
    disagree,
    pass,
  }: {
    agree: number;
    disagree: number;
    pass: number;
  }): OpinionVoteBreakdown[] | undefined {
    if (prioritizing) return undefined;
    const total = agree + disagree + pass;
    return [
      {
        choice: "disagree",
        label: m.authoring_disagree(),
        count: disagree,
        percentage: (100 * disagree) / total,
      },
      {
        choice: "pass",
        label: m.authoring_unsure(),
        count: pass,
        percentage: (100 * pass) / total,
      },
      {
        choice: "agree",
        label: m.authoring_agree(),
        count: agree,
        percentage: (100 * agree) / total,
      },
    ];
  }
  const samples: ModerationOpinion[] = [
    {
      opinionSlugId: "sample-crossings",
      identity: {
        kind: "submitted",
        participant: { username: "silver_thyme" },
        createdAt: Date.UTC(2026, 4, 2, 8, 15),
      },
      text: m.demo_crossings(),
      voteBreakdown: votes({ agree: 80, disagree: 32, pass: 16 }),
    },
    {
      opinionSlugId: "sample-benches",
      identity: {
        kind: "submitted",
        participant: { label: "guest" },
        createdAt: Date.UTC(2026, 4, 2, 9),
      },
      text: m.demo_benches(),
      voteBreakdown: votes({ agree: 9, disagree: 8, pass: 3 }),
    },
    {
      opinionSlugId: "sample-buses",
      identity: {
        kind: "submitted",
        participant: { label: "anonymous" },
        createdAt: Date.UTC(2026, 4, 2, 10),
      },
      text: m.demo_buses(),
      voteBreakdown: votes({ agree: 3, disagree: 1, pass: 0 }),
      move: { reason: "off_topic", explanation: "" },
    },
  ];
  const rows = new SvelteMap(samples.map((row) => [row.opinionSlugId, row]));
  return {
    get opinions(): readonly ModerationOpinion[] {
      return Array.from(rows.values());
    },
    move: ({ opinionSlugId, reason, explanation }: OpinionMove) => {
      const row = rows.get(opinionSlugId);
      if (!row || row.move) return false;
      rows.set(opinionSlugId, { ...row, move: { reason, explanation } });
      return true;
    },
    undo: (opinionSlugId: string) => {
      const row = rows.get(opinionSlugId);
      if (!row?.move) return false;
      rows.set(opinionSlugId, { ...row, move: undefined });
      return true;
    },
  };
}

export type SampleOpinionReview = ReturnType<typeof createSampleOpinionReview>;
