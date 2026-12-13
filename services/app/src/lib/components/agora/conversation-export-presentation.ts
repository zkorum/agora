import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

export function exportDates() {
  return new Intl.DateTimeFormat(getLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export const exportStatuses = {
  processing: m.conversation_export_processing,
  completed: m.conversation_export_completed,
  expired: m.conversation_export_expired,
  cancelled: m.conversation_export_cancelled,
  failed: m.conversation_export_failed,
};

export const exportFailureMessages = {
  timeout: m.notification_timeout,
  server_restart: m.notification_processing_error,
  processing_error: m.notification_processing_error,
  snapshot_deleted: m.notification_processing_error,
  snapshot_incomplete: m.notification_processing_error,
};
