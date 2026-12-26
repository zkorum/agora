import "./shared-backend/processFailure.js";
import pino from "pino";
import { createLogPrivacy } from "./shared-backend/logPrivacy.js";

const messages = {
  accounts: "Account cleanup failed",
  survey: "Survey choice sweep failed",
  exportReferences: "Export reference cleanup failed",
  images: "Managed image cleanup failed",
};
const privacy = createLogPrivacy({
  sourceRoot: new URL("./", import.meta.url),
  messageTemplates: Object.values(messages).map((message) => ({ parts: [message] })),
});
export const log = pino({
  ...privacy.options,
  base: { service: "deletion-worker" },
});

export function reportCleanupFailure({
  job, error, count,
}: {
  job: keyof typeof messages;
  error?: unknown;
  count?: number;
}) {
  log.error({ event: "cleanup_failed", err: error, count }, messages[job]);
}
