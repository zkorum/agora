import type {
  ConversationExports,
  ExportOptions,
} from "#lib/api/conversation-exports.js";

import type { samples } from "./export-samples.js";

interface PracticeExport {
  exportSlugId: string;
  createdAt: string;
  format: ExportOptions["format"];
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
}: Pick<PracticeExport, "createdAt" | "exportSlugId">) {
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

/** Each facilitator Preview owns its history and can download only sample files. */
export function createPracticeConversationExports({
  conversationId,
  hasOpinions,
  now = Date.now,
}: {
  conversationId: string;
  hasOpinions: boolean;
  now?: () => number;
}): ConversationExports {
  const history: PracticeExport[] = [];
  let trustedSamples: typeof samples | undefined;
  function readiness(
    time: number,
  ): Awaited<ReturnType<ConversationExports["readiness"]>> {
    const latest = history.at(0);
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
    readiness: () => Promise.resolve(readiness(now())),
    history: () => {
      const time = now();
      return Promise.resolve(
        history
          .slice(0, historyLimit)
          .flatMap(({ exportSlugId, createdAt }) => {
            const status = statusAt({ createdAt, time });
            return status === "expired"
              ? []
              : [{ exportSlugId, createdAt, status }];
          }),
      );
    },
    request: ({ format, includeVotes }) => {
      if (includeVotes)
        return Promise.reject(new Error("Owner access required"));
      if (!hasOpinions)
        return Promise.resolve({ success: false, reason: "no_opinions" });
      const time = now();
      const state = readiness(time);
      if (state.status === "active")
        return Promise.resolve(
          history.at(0)?.format === format
            ? queued(state)
            : { success: false, reason: "active_export_in_progress" },
        );
      if (state.status === "cooldown")
        return Promise.resolve({
          success: true,
          status: "cooldown_active",
          cooldownEndsAt: state.cooldownEndsAt,
        });
      const record = {
        format,
        createdAt: new Date(time).toISOString(),
        exportSlugId: crypto.randomUUID(),
      };
      history.unshift(record);
      return Promise.resolve(queued(record));
    },
    status: async (exportSlugId) => {
      const record = history.find((row) => row.exportSlugId === exportSlugId);
      if (!record) throw new Error("Export not found");
      const { createdAt, format } = record;
      const expiresAt = expiry(createdAt);
      const base = {
        exportSlugId,
        conversationSlugId: conversationId,
        createdAt,
        expiresAt,
      };
      const status = statusAt({ createdAt, time: now() });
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
    },
  };
}
