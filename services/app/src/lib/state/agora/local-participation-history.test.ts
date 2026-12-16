import { expect, test } from "vitest";

import {
  createLocalParticipationHistory,
  recentHistory,
} from "./local-participation-history.js";

test("guest visits stay in their tab and an invitation denial removes the destination", () => {
  const projectInvitationAddress = "p_abcdefg";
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

test("a reused public address keeps both visits without replacing an invitation proof", () => {
  const guest = createLocalParticipationHistory();
  const original = {
    projectInvitationAddress: "garden",
    projectIdentity: "00000000-0000-4000-8000-000000000001",
    title: "Garden",
    conversationCount: 1,
  };
  const invitation = { ...original, projectInvitationAddress: "p_abcdefg" };
  const claimant = {
    ...original,
    projectIdentity: "00000000-0000-4000-8000-000000000002",
  };
  guest.update({ visit: invitation });
  guest.update({ visit: original });
  guest.update({ deniedProjectInvitationAddress: "garden" });
  expect(guest.update({ visit: claimant })).toMatchObject([
    claimant,
    original,
    invitation,
  ]);
  expect(
    guest.update({ deniedProjectInvitationAddress: "p_abcdefg" }),
  ).toMatchObject([claimant, original]);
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
