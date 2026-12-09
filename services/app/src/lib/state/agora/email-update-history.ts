import { z } from "zod";

import {
  EMAIL_UPDATE_ACTIVITY_LIMIT,
  emailUpdateActivitySchema,
  validateEmailUpdateBody,
  validateEmailUpdateSubject,
} from "$logic/agora/email-update.js";

const historyLimit = 50;
const storageLimit = 2_000_000;
const recordSchema = z
  .strictObject({
    id: z.uuid(),
    subject: z
      .string()
      .refine((value) => validateEmailUpdateSubject(value).issue === undefined),
    body: z
      .string()
      .refine((value) => validateEmailUpdateBody(value).issue === undefined),
    // Check cardinality before Zod visits individual items in a stored snapshot.
    activities: z
      .unknown()
      .refine(
        (items) =>
          Array.isArray(items) &&
          items.length > 0 &&
          items.length <= EMAIL_UPDATE_ACTIVITY_LIMIT,
        "Invalid email update audience size",
      )
      .pipe(z.array(emailUpdateActivitySchema))
      .refine(
        (items) => new Set(items.map(({ id }) => id)).size === items.length,
      )
      .readonly(),
    createdAt: z.iso.datetime(),
  })
  .readonly();
export type PreviewEmailUpdate = z.infer<typeof recordSchema>;

function restore(saved: string | null): PreviewEmailUpdate[] {
  const records = new Map<string, PreviewEmailUpdate>();
  try {
    // Older versions could write an oversized snapshot. Recover valid recent
    // entries within the browser's usual quota, without parsing unbounded data.
    if (!saved || saved.length > 5_242_880) return [];
    const rows: unknown = JSON.parse(saved);
    if (Array.isArray(rows)) {
      for (const row of rows.slice(0, historyLimit)) {
        const result = recordSchema.safeParse(row);
        if (result.success && !records.has(result.data.id))
          records.set(result.data.id, result.data);
      }
    }
  } catch {
    // A malformed snapshot cannot be restored.
  }
  return [...records.values()];
}

function createProjectHistory(key: string | undefined) {
  let records: PreviewEmailUpdate[] = [];
  let storage: Storage | undefined;
  if (key !== undefined) {
    try {
      storage = window.sessionStorage;
      records = restore(storage.getItem(key));
    } catch {
      // If the initial read failed, later writes must not replace an unseen history.
      storage = undefined;
    }
  }
  return {
    get records(): readonly PreviewEmailUpdate[] {
      return records;
    },
    record(input: Pick<PreviewEmailUpdate, "subject" | "body" | "activities">) {
      const entry = recordSchema.parse({
        ...input,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      });
      const next = [entry, ...records].slice(0, historyLimit);
      if (!storage || key === undefined) {
        records = next;
        return;
      }

      // Keep a newest-first prefix. A long audience can reach the storage
      // budget well before the record-count limit.
      const parts: string[] = [];
      let size = 2;
      for (const record of next) {
        const part = JSON.stringify(record);
        size += part.length + (parts.length ? 1 : 0);
        if (size > storageLimit) break;
        parts.push(part);
      }
      try {
        storage.setItem(key, `[${parts.join(",")}]`);
        records = next.slice(0, parts.length);
      } catch {
        // A quota failure is a successful memory-only send, not a reason to retry it.
        records = next;
      }
    },
  };
}

/** Owned by one workspace identity; anonymous history never touches storage. */
export function createEmailUpdateHistory(userId: string | undefined) {
  const projects = new Map<string, ReturnType<typeof createProjectHistory>>();
  return {
    forProject(projectSlug: string) {
      const existing = projects.get(projectSlug);
      if (existing) return existing;
      const key =
        userId === undefined
          ? undefined
          : `agora:preview-email-updates:v1:${encodeURIComponent(userId)}:${projectSlug}`;
      const history = createProjectHistory(key);
      projects.set(projectSlug, history);
      return history;
    },
  };
}
