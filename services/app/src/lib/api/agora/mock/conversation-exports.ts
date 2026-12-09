import { z } from "zod";

import type { ConversationExports } from "#lib/api/conversation-exports.js";
import type { createMockResponse } from "#lib/api/mock-response.js";

import type { samples } from "./export-samples.js";

const demoExportSchema = z.strictObject({
  exportSlugId: z.string(),
  createdAt: z.iso.datetime(),
  format: z.enum(["xlsx", "parquet"]),
});
type DemoExport = z.infer<typeof demoExportSchema>;

export const demoExportHistorySchema = z.array(demoExportSchema);

export interface DemoExportStore {
  history: readonly DemoExport[];
  eligibility: () =>
    | "eligible"
    | "conversation_not_found"
    | "unsupported_conversation_type"
    | "no_opinions";
  prepend: (record: DemoExport) => void;
}

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const cooldownMs = 120_000;
// The export history endpoint lists at most seven unexpired requests, newest first.
const historyLimit = 7;

function expiry(createdAt: string) {
  return new Date(Date.parse(createdAt) + retentionMs).toISOString();
}

function queued({
  createdAt,
  exportSlugId,
}: Pick<DemoExport, "createdAt" | "exportSlugId">) {
  return {
    success: true,
    status: "queued",
    createdAt,
    exportSlugId,
    expiresAt: expiry(createdAt),
  } as const;
}

function statusAt({ createdAt, time }: { createdAt: string; time: number }) {
  const age = time - Date.parse(createdAt);
  if (age >= retentionMs) return "expired";
  return age < 1_000 ? "processing" : "completed";
}

export function createDemoConversationExports({
  conversationId,
  load,
  respond,
  now,
  newId,
}: {
  conversationId: string;
  load: () => DemoExportStore;
  respond: ReturnType<typeof createMockResponse>;
  now: () => Date;
  newId: () => string;
}): ConversationExports {
  let trustedSamples: typeof samples | undefined;
  function readiness({
    latest,
    time,
  }: {
    latest: DemoExport | undefined;
    time: number;
  }): Awaited<ReturnType<ConversationExports["readiness"]>> {
    if (latest) {
      const { createdAt, exportSlugId } = latest;
      if (statusAt({ createdAt, time }) === "processing") {
        return { status: "active", exportSlugId, createdAt };
      }
      const next = Date.parse(createdAt) + cooldownMs;
      if (next > time) {
        return {
          status: "cooldown",
          cooldownEndsAt: new Date(next).toISOString(),
          lastExportSlugId: exportSlugId,
        };
      }
    }
    // Local workspace edit controls are not evidence of server-verified ownership.
    return { status: "ready", canIncludeVotes: false };
  }
  return {
    sample: true,
    acceptsDownload: ({ fileName, downloadUrl }) =>
      trustedSamples !== undefined &&
      Object.values(trustedSamples).some(
        (file) =>
          file.fileName === fileName && file.downloadUrl === downloadUrl,
      ),
    readiness: () =>
      respond(() =>
        readiness({ latest: load().history.at(0), time: now().getTime() }),
      ),
    history: () =>
      respond(() => {
        const time = now().getTime();
        return load()
          .history.slice(0, historyLimit)
          .flatMap(({ exportSlugId, createdAt }) => {
            const status = statusAt({ createdAt, time });
            return status === "expired"
              ? []
              : [{ exportSlugId, createdAt, status }];
          });
      }),
    request: ({ format, includeVotes }) =>
      respond(() => {
        if (includeVotes) throw new Error("Owner access required");
        const { history, eligibility, prepend } = load();
        const outcome = eligibility();
        if (outcome !== "eligible") return { success: false, reason: outcome };
        const date = now();
        const latest = history.at(0);
        const state = readiness({ latest, time: date.getTime() });
        if (state.status === "active")
          return latest?.format === format
            ? queued(state)
            : { success: false, reason: "active_export_in_progress" };
        if (state.status === "cooldown")
          return {
            success: true,
            status: "cooldown_active",
            cooldownEndsAt: state.cooldownEndsAt,
          };
        const record = {
          format,
          createdAt: date.toISOString(),
          exportSlugId: newId(),
        };
        prepend(record);
        return queued(record);
      }),
    status: (exportSlugId) =>
      respond(async () => {
        const record = load().history.find(
          (row) => row.exportSlugId === exportSlugId,
        );
        if (!record) throw new Error("Export not found");
        const { createdAt, format } = record;
        const expiresAt = expiry(createdAt);
        const base = {
          exportSlugId,
          conversationSlugId: conversationId,
          createdAt,
          expiresAt,
        };
        const status = statusAt({ createdAt, time: now().getTime() });
        if (status === "expired")
          return { ...base, status, deletedAt: expiresAt };
        if (status === "processing") return { ...base, status };
        // Keep the binary fixtures out of workspace startup and history-only reads.
        trustedSamples ??= (await import("./export-samples.js")).samples;
        return {
          ...base,
          status,
          bundle: {
            ...trustedSamples[format],
            urlExpiresAt: expiresAt,
          },
        };
      }),
  };
}
