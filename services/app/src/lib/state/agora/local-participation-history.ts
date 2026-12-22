import type { ConversationPage } from "#lib/api/conversation-page-query.js";
import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
export const retention = 30 * 24 * 60 * 60 * 1000;
export interface StandaloneConversationVisit {
  conversationSlugId: string;
  title: string;
  projectTitle?: string;
  projectAddress?: string;
  description?: string;
  kind: ConversationPage["presentation"]["conversationType"];
  method?: PrioritizationMethod;
  status: "open" | "closed";
}
type StandaloneConversationVisitEntry = StandaloneConversationVisit & {
  visitedAt: number;
  participated: boolean;
};
export interface ProjectInvitationVisit {
  projectInvitationAddress: string;
  projectSlugId?: string;
  projectIdentity?: string;
  title: string;
  conversationCount: number;
  description?: string;
  organization?: string;
}
type ProjectInvitationVisitEntry = ProjectInvitationVisit & {
  visitedAt: number;
  participated: boolean;
};
export type ParticipationHistoryEntry =
  StandaloneConversationVisitEntry | ProjectInvitationVisitEntry;
function destinationKey(entry: ParticipationHistoryEntry) {
  if ("conversationSlugId" in entry)
    return `activity/${entry.conversationSlugId}`;
  // Public addresses can change hands. Keep the original visit through a
  // rename, separately from proof that this guest opened an invitation.
  if (entry.projectIdentity && !entry.projectInvitationAddress.startsWith("p_"))
    return `project-version/${entry.projectIdentity}`;
  return `project/${entry.projectInvitationAddress}`;
}
export function nextHistoryExpiry(
  entries: readonly ParticipationHistoryEntry[],
) {
  return entries.length
    ? entries[entries.length - 1].visitedAt + retention
    : undefined;
}

export function recentHistory(
  entries: readonly ParticipationHistoryEntry[],
  now = Date.now(),
) {
  const cutoff = now - retention;
  const distinct = new Map<string, ParticipationHistoryEntry>();
  for (const source of entries) {
    if (source.visitedAt <= cutoff) continue;
    // Account visits use server time, which may be ahead of this device.
    const entry =
      source.visitedAt > now ? { ...source, visitedAt: now } : source;
    const key = destinationKey(entry);
    const previous = distinct.get(key);
    if (!previous || entry.visitedAt > previous.visitedAt)
      distinct.set(key, entry);
  }
  return [...distinct.values()].sort((a, b) => b.visitedAt - a.visitedAt);
}

// This lifetime belongs to one guest in one tab. Never merge it into an account.
export function createLocalParticipationHistory() {
  let entries: readonly ParticipationHistoryEntry[] = [];
  return {
    update({
      visit,
      deniedProjectInvitationAddress,
    }: {
      visit?: StandaloneConversationVisit | ProjectInvitationVisit;
      deniedProjectInvitationAddress?: string;
    } = {}) {
      if (visit)
        entries = recentHistory([
          { ...visit, visitedAt: Date.now(), participated: false },
          ...entries,
        ]);
      else if (deniedProjectInvitationAddress?.startsWith("p_"))
        entries = entries.filter(
          (e) =>
            !("projectInvitationAddress" in e) ||
            e.projectInvitationAddress !== deniedProjectInvitationAddress,
        );
      else if ((nextHistoryExpiry(entries) ?? Infinity) <= Date.now())
        entries = recentHistory(entries);
      return entries;
    },
  };
}
