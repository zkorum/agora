import { afterEach, expect, test, vi } from "vitest";

import { createEmailUpdateHistory } from "./email-update-history.js";

afterEach(() => vi.unstubAllGlobals());

const update = {
  subject: "Crossing results",
  body: "The results are ready.",
  activities: [
    { id: "dd21a9aa-edba-42ff-8701-000000000001", title: "Crossings" },
  ],
};

test("history accepts Unicode character limits and rejects unsafe subjects without recording them", () => {
  const history = createEmailUpdateHistory(undefined).forProject("riverside");
  const subject = "🌿".repeat(140);
  const body = "🌿".repeat(10_000);
  history.record({ ...update, subject, body });
  for (const invalid of [
    { subject: `${subject}a`, body },
    { subject, body: `${body}a` },
    { subject: "Results\u202e", body },
    { subject, body: "\u200b" },
  ]) {
    expect(() => {
      history.record({ ...update, ...invalid });
    }).toThrow();
  }
  expect(history.records).toHaveLength(1);
  expect(history.records[0]).toMatchObject({ subject, body });
});

test("large audiences retain the newest updates after reload without crossing account or project boundaries", () => {
  const saved = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    },
  });
  const history = createEmailUpdateHistory("alice").forProject("riverside");
  const activities = Array.from({ length: 1_000 }, () => ({
    id: crypto.randomUUID(),
    title: "A".repeat(150),
  }));
  for (let i = 1; i <= 12; i++) {
    history.record({ ...update, activities, subject: `Update ${String(i)}` });
  }
  const reloaded = createEmailUpdateHistory("alice").forProject("riverside");
  expect(reloaded.records[0]?.subject).toBe("Update 12");
  expect(reloaded.records.some(({ subject }) => subject === "Update 1")).toBe(
    false,
  );
  expect(reloaded.records.map(({ id }) => id)).toEqual(
    history.records.map(({ id }) => id),
  );
  expect(
    createEmailUpdateHistory("bob").forProject("riverside").records,
  ).toEqual([]);
  expect(createEmailUpdateHistory("alice").forProject("other").records).toEqual(
    [],
  );
  createEmailUpdateHistory(undefined).forProject("riverside").record(update);
  expect(saved.size).toBe(1);
});

test("a failed initial storage read cannot overwrite earlier updates", () => {
  let saved: string | null = null;
  const getItem = vi.fn(() => saved);
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem,
      setItem: (_key: string, value: string) => {
        saved = value;
      },
    },
  });
  const open = () => createEmailUpdateHistory("alice").forProject("riverside");
  open().record(update);
  getItem.mockImplementationOnce(() => {
    throw new Error("storage unavailable");
  });
  const fallback = open();
  fallback.record({ ...update, subject: "Temporary update" });
  expect(fallback.records[0]?.subject).toBe("Temporary update");
  expect(open().records.map(({ subject }) => subject)).toEqual([
    update.subject,
  ]);
});

test("one invalid stored record does not hide a valid update", () => {
  const entry = {
    ...update,
    id: crypto.randomUUID(),
    createdAt: "2026-01-01T10:00:00.000Z",
  };
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: () =>
        JSON.stringify([
          { ...entry, id: crypto.randomUUID(), subject: "two\nlines" },
          entry,
        ]),
    },
  });
  expect(
    createEmailUpdateHistory("alice").forProject("riverside").records,
  ).toEqual([entry]);
});
