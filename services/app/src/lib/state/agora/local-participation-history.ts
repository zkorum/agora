import { z } from "zod";

import { projectOrganizationSlugSchema } from "$logic/agora/project-fields.js";

const limit = 50;
const retention = 30 * 24 * 60 * 60 * 1000;
const entrySchema = z.strictObject({
  projectSlug: projectOrganizationSlugSchema,
  conversationId: z.uuid().optional(),
  visitedAt: z.number().int().nonnegative(),
  participated: z.boolean(),
});
const savedHistory = z.array(entrySchema).max(limit);
export type ParticipationHistoryEntry = z.infer<typeof entrySchema>;
export type HistoryVisit = Pick<
  ParticipationHistoryEntry,
  "projectSlug" | "conversationId"
> & {
  participated?: boolean;
};

function destinationKey({ projectSlug, conversationId }: HistoryVisit) {
  return `${projectSlug}/${conversationId ?? ""}`;
}

// All published snapshots are sorted newest first.
export function nextHistoryExpiry(
  entries: readonly ParticipationHistoryEntry[],
) {
  return entries.length
    ? entries[entries.length - 1].visitedAt + retention
    : undefined;
}

export function recentHistory(entries: readonly ParticipationHistoryEntry[]) {
  const now = Date.now();
  const cutoff = now - retention;
  const distinct = new Map<string, ParticipationHistoryEntry>();
  for (const source of entries) {
    if (source.visitedAt <= cutoff) continue;
    // Clock differences (or tampered browser storage) must not create an
    // unrenderable date or pin an entry above every later visit indefinitely.
    const entry =
      source.visitedAt > now ? { ...source, visitedAt: now } : source;
    const key = destinationKey(entry);
    const previous = distinct.get(key);
    distinct.set(
      key,
      previous
        ? {
            ...entry,
            visitedAt: Math.max(entry.visitedAt, previous.visitedAt),
            participated: entry.participated || previous.participated,
          }
        : entry,
    );
  }
  return [...distinct.values()]
    .sort((a, b) => b.visitedAt - a.visitedAt)
    .slice(0, limit);
}

// Examples fill unused places in the display, never in the account's stored snapshot.
export function withHistoryExamples({
  visits,
  examples,
}: {
  visits: readonly ParticipationHistoryEntry[];
  examples: readonly ParticipationHistoryEntry[];
}) {
  if (!examples.length || visits.length >= limit) return visits;
  const visited = new Set(visits.map(destinationKey));
  const extra = recentHistory(examples)
    .filter((entry) => !visited.has(destinationKey(entry)))
    .slice(0, limit - visits.length);
  return [...visits, ...extra].sort((a, b) => b.visitedAt - a.visitedAt);
}

function decode(saved: string | null): ParticipationHistoryEntry[] {
  if (!saved) return [];
  try {
    return savedHistory.safeParse(JSON.parse(saved)).data ?? [];
  } catch {
    return [];
  }
}

/** One cache per identity lifetime, never shared with a later owner. */
export function createLocalParticipationHistory(key: string | undefined) {
  let entries: readonly ParticipationHistoryEntry[] = [];
  let lastSaved: string | null | undefined;
  let memoryOnly = false;

  function update({
    visit,
    cleared = false,
  }: { visit?: HistoryVisit; cleared?: boolean } = {}) {
    let saved: string | null | undefined;
    if (key !== undefined) {
      try {
        const raw = window.localStorage.getItem(key);
        // Bound both parsing and caching if same-origin code replaced our data.
        saved = raw !== null && raw.length > 32_768 ? "" : raw;
      } catch {
        // undefined: cannot read the authoritative snapshot. Do not write it.
      }
    }

    const now = Date.now();
    const expiry = nextHistoryExpiry(entries);
    let normalize =
      (expiry !== undefined && expiry <= now) ||
      (entries[0]?.visitedAt ?? 0) > now;
    if (saved !== undefined && (saved !== lastSaved || cleared)) {
      // null is a successful read of a missing key, not a storage error.
      entries = decode(saved);
      lastSaved = saved;
      memoryOnly = false;
      normalize = true;
    }
    let toSave: readonly ParticipationHistoryEntry[] | undefined;
    if (visit) {
      const { projectSlug, conversationId, participated = false } = visit;
      const entry = {
        projectSlug,
        conversationId,
        participated,
        visitedAt: now,
      };
      entries = recentHistory([entry, ...entries]);
      // If storage recovers, persist this visit, not older fallback-only visits.
      // A clear while storage was unavailable may leave the same raw value.
      toSave =
        memoryOnly && saved !== undefined
          ? recentHistory([entry, ...decode(saved)])
          : entries;
    } else if (normalize) {
      const recent = recentHistory(entries);
      const pruned =
        recent.length !== entries.length ||
        entries.some((e) => e.visitedAt > now);
      entries = recent;
      if (pruned && !memoryOnly) toSave = entries;
    }

    if (visit) memoryOnly = true;
    if (toSave && key !== undefined && saved !== undefined) {
      try {
        const serialized = JSON.stringify(toSave);
        window.localStorage.setItem(key, serialized);
        entries = toSave;
        lastSaved = serialized;
        memoryOnly = false;
      } catch {
        // Keep this tab's visits while storage remains unchanged/read-only.
      }
    }
    return entries;
  }
  return { update };
}
