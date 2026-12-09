import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  clearStatementDrafts,
  readStatementDraft,
  removeStatementDraft,
  saveStatementDraft,
  type StatementDraftOwner,
} from "./participant-statement-draft.js";

const owner: StatementDraftOwner = { kind: "user", userId: "alice" };
const other: StatementDraftOwner = { kind: "user", userId: "bob" };
const location = { owner, conversationId: "conversation" };

beforeEach(() => {
  // Node's sessionStorage provides a real, process-local Web Storage instance.
  vi.stubGlobal("window", { localStorage: sessionStorage });
});

afterEach(() => {
  clearStatementDrafts(owner);
  clearStatementDrafts(other);
  vi.unstubAllGlobals();
});

it("preserves a newer saved statement when an older editor clears its draft", () => {
  saveStatementDraft({ ...location, body: "First version" });
  const savedBody = readStatementDraft(location);
  saveStatementDraft({ ...location, body: "Second version" });
  removeStatementDraft({ ...location, savedBody });
  expect(readStatementDraft(location)).toBe("Second version");
});

it("clears every draft of the outgoing user and leaves other users' drafts intact", () => {
  const next = { owner, conversationId: "another-conversation" };
  const otherLocation = { ...location, owner: other };
  saveStatementDraft({ ...location, body: "One" });
  saveStatementDraft({ ...next, body: "Two" });
  saveStatementDraft({ ...otherLocation, body: "Three" });
  clearStatementDrafts(owner);
  expect(readStatementDraft(location)).toBe("");
  expect(readStatementDraft(next)).toBe("");
  expect(readStatementDraft(otherLocation)).toBe("Three");
});
