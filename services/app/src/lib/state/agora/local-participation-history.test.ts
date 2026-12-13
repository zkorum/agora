import { expect, test } from "vitest";

import {
  createLocalParticipationHistory,
  recentHistory,
} from "./local-participation-history.js";

test("guest visits stay in their tab and an invitation denial removes the destination", () => {
  const projectInvitationAddress = "p_abcdefghijklmnopqrstuv";
  const visit = {
    projectInvitationAddress,
    title: "Neighbourhood",
    conversationCount: 2,
  };
  const guest = createLocalParticipationHistory();
  expect(guest.update({ visit })).toMatchObject([
    { ...visit, participated: false },
  ]);
  expect(createLocalParticipationHistory().update()).toEqual([]);
  expect(
    guest.update({ deniedProjectInvitationAddress: projectInvitationAddress }),
  ).toEqual([]);
});

test("a repeat visit refreshes only that destination and no count limit displaces recent visits", () => {
  const now = Date.now();
  const active = Array.from({ length: 86 }, (_, i) => ({
    projectInvitationAddress: `project-${i}`,
    title: "Project",
    conversationCount: 0,
    visitedAt: now - i,
    participated: false,
  }));
  const expired = {
    ...active[0],
    projectInvitationAddress: "expired",
    visitedAt: now - 30 * 24 * 60 * 60 * 1000,
  };
  expect(
    recentHistory(
      [expired, ...active.toReversed(), { ...active[0], visitedAt: now - 100 }],
      now,
    ),
  ).toEqual(active);
});
