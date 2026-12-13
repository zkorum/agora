import type { ConversationOnboardingPreferenceSaveRequest } from "src/shared/types/dto";
import { useBackendConversationEmailUpdatesApi } from "src/utils/api/conversationUpdates/conversationEmailUpdates";

import { useParticipationStatusCache } from "./useParticipationStatusQuery";
import { useParticipationViewerLifetime } from "./useParticipationViewerLifetime";

export function useSaveOnboardingPreference() {
  const api = useBackendConversationEmailUpdatesApi();
  const cache = useParticipationStatusCache();
  const lifetime = useParticipationViewerLifetime();

  async function checkPreference(
    request: ConversationOnboardingPreferenceSaveRequest
  ): Promise<"confirmed" | "not_saved" | "unconfirmed" | undefined> {
    const isCurrent = lifetime.capture();
    try {
      const consent = await api.readOnboardingPreference({
        conversationSlugId: request.conversationSlugId,
        isCurrent,
      });
      if (!isCurrent()) return undefined;
      const scope =
        request.operation === "set_project_preference"
          ? "project"
          : "conversation";
      if (
        consent?.state !== (request.enabled ? "enabled" : "disabled") ||
        consent.scope !== scope
      )
        return "not_saved";
      // Consent alone does not establish admission (a survey may still be due).
      cache.resetStatus(request.conversationSlugId);
      return "confirmed";
    } catch {
      return isCurrent() ? "unconfirmed" : undefined;
    }
  }

  async function savePreference(
    request: ConversationOnboardingPreferenceSaveRequest
  ) {
    const isCurrent = lifetime.capture();
    let result;
    try {
      result = await api.saveOnboardingPreference({ request, isCurrent });
    } catch {
      if (!isCurrent()) return undefined;
      // A lost reply can hide a committed choice. Never replay the write.
      return await checkPreference(request);
    }
    if (!isCurrent() || result.status === "cancelled") return undefined;
    const response = result.data;
    if (response.success)
      cache.setStatus({
        conversationSlugId: request.conversationSlugId,
        status: response.participationStatus,
      });
    return response;
  }
  return { savePreference, checkPreference };
}
