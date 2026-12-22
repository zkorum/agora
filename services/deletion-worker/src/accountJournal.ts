import { randomUUID } from "node:crypto";
import { link, lstat, open, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { deletionRestoreJournalEntrySchema } from "@/shared-backend/deletionRestoreJournal.js";

export async function ensureJournalEntry({
  directory,
  userId,
  journalEntryId,
  reason,
  acceptedAt,
  publish,
  journalId,
}: {
  directory: string;
  journalId: string;
  publish: boolean;
  userId: string;
  journalEntryId: string;
  reason: "account_deletion" | "guest_merge";
  acceptedAt: Date;
}) {
  const entry = deletionRestoreJournalEntrySchema.parse({
    id: journalEntryId,
    subject: { kind: "account", id: userId },
    action: reason === "guest_merge" ? "guest_merge" : "hide",
    occurredAt: acceptedAt,
    purgeEligibleAt: acceptedAt,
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
