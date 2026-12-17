import { randomUUID } from "node:crypto";
import { link, lstat, open, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { deletionRestoreJournalEntrySchema } from "@/shared-backend/deletionRestoreJournal.js";

// This directory must be on durable storage outside PostgreSQL's restore
// domain. Publish by hard link so a retry can never replace an earlier event.
export async function ensureJournalEntry({
  directory,
  userId,
  journalEntryId,
  acceptedAt,
  publish,
  journalId,
}: {
  directory: string;
  journalId: string;
  publish: boolean;
  userId: string;
  journalEntryId: string;
  acceptedAt: Date;
}) {
  const entry = deletionRestoreJournalEntrySchema.parse({
    id: journalEntryId,
    subject: { kind: "account", id: userId },
    action: "hide",
    occurredAt: acceptedAt,
    purgeEligibleAt: acceptedAt,
    // Minimum only. Never expire before the last pre-erasure backup expires.
    retainUntil: new Date(acceptedAt.getTime() + 45 * 86400_000),
  });
  const contents = JSON.stringify(entry);
  const destination = join(directory, `${entry.id}.json`);
  const dir = await open(directory, "r");
  try {
    // Missing mounts must never silently become local journals.
    const marker = join(directory, ".journal-id");
    if (!(await lstat(marker)).isFile() || (await readFile(marker, "utf8")).trim() !== journalId) {
      throw new Error("Wrong deletion journal");
    }
    try {
      if (!(await lstat(destination)).isFile()) throw new Error("Invalid deletion journal object");
    } catch (error) {
      if (!publish || !(error instanceof Error && "code" in error && error.code === "ENOENT"))
        throw error;
      const path = join(directory, `.${randomUUID()}.tmp`);
      const file = await open(path, "wx", 0o400);
      try {
        await file.writeFile(contents);
        await file.sync();
        await link(path, destination);
      } finally {
        await file.close();
        await unlink(path);
      }
    }
    await dir.sync();
    if ((await readFile(destination, "utf8")) !== contents) {
      throw new Error("Deletion journal conflict");
    }
  } finally {
    await dir.close();
  }
}
