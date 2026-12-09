import { afterEach, expect, test, vi } from "vitest";

import {
  createLocalParticipationHistory,
  recentHistory,
  withHistoryExamples,
} from "./local-participation-history.js";

afterEach(() => vi.unstubAllGlobals());

test("a stale writer cannot resurrect cleared visits or their participation markers", () => {
  const saved = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    },
  });
  const first = createLocalParticipationHistory("account");
  const second = createLocalParticipationHistory("account");
  const visit = { projectSlug: "sample", participated: true };
  first.update({ visit });
  second.update({ visit: { projectSlug: "other" } });
  saved.delete("account");
  second.update({ visit: { projectSlug: "sample" } });
  expect(
    first
      .update()
      .map(({ projectSlug, participated }) => ({ projectSlug, participated })),
  ).toEqual([
    {
      projectSlug: "sample",
      participated: false,
    },
  ]);
});

test("blocked storage preserves tab memory without replaying it on recovery", () => {
  let saved: string | null = null;
  let readable = true;
  let writable = false;
  vi.stubGlobal("window", {
    localStorage: {
      getItem: () => {
        if (!readable) throw new Error("blocked");
        return saved;
      },
      setItem: (_key: string, value: string) => {
        if (!writable) throw new Error("quota exceeded");
        saved = value;
      },
    },
  });
  const history = createLocalParticipationHistory("account");
  history.update({ visit: { projectSlug: "first" } });
  readable = false;
  history.update({ visit: { projectSlug: "second" } });
  expect(history.update().map((entry) => entry.projectSlug)).toEqual([
    "second",
    "first",
  ]);
  readable = true;
  expect(history.update()).toHaveLength(2);
  writable = true;
  history.update({ visit: { projectSlug: "after-recovery" } });
  expect(
    createLocalParticipationHistory("account")
      .update()
      .map((e) => e.projectSlug),
  ).toEqual(["after-recovery"]);
  saved = "[]";
  expect(history.update()).toEqual([]);
});

test("revisiting an activity preserves participation without marking its project visit", () => {
  const project = {
    projectSlug: "sample",
    visitedAt: Date.now() - 10,
    participated: false,
  };
  const activity = {
    ...project,
    conversationId: "dd21a9aa-edba-42ff-8701-000000000001",
  };
  expect(
    recentHistory([
      project,
      { ...activity, participated: true },
      { ...activity, visitedAt: project.visitedAt + 1 },
    ]),
  ).toEqual([
    { ...activity, participated: true, visitedAt: project.visitedAt + 1 },
    project,
  ]);
});

test("expired and older destinations do not displace the most recent fifty", () => {
  const now = Date.now();
  const row = { visitedAt: now, participated: false };
  const expired = {
    ...row,
    projectSlug: "old",
    visitedAt: now - 30 * 24 * 60 * 60 * 1000,
  };
  expect(recentHistory([expired])).toEqual([]);
  const active = Array.from({ length: 51 }, (_, i) => ({
    ...row,
    projectSlug: `p-${String(i)}`,
    visitedAt: now - i,
  }));
  expect(recentHistory([...active.toReversed(), expired])).toEqual(
    active.slice(0, 50),
  );
});

test("recent examples cannot displace or mark an older real visit", () => {
  const now = Date.now();
  const visits = Array.from({ length: 49 }, (_, i) => ({
    projectSlug: `visited-${i}`,
    visitedAt: now - 100 - i,
    participated: false,
  }));
  const newestExample = {
    projectSlug: "new",
    visitedAt: now - 1,
    participated: false,
  };
  expect(
    withHistoryExamples({
      visits,
      examples: [
        { ...visits[0], visitedAt: now, participated: true },
        newestExample,
        { ...newestExample, projectSlug: "older", visitedAt: now - 2 },
      ],
    }),
  ).toEqual([newestExample, ...visits]);
});
