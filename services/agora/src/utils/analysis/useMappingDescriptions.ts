import { useDocumentVisibility, useTimeoutFn } from "@vueuse/core";
import { useAuthenticationStore } from "src/stores/authentication";
import { useLanguageStore } from "src/stores/language";
import type { AnalysisData } from "src/utils/api/comment/comment";
import { useBackendContentTranslationApi } from "src/utils/api/contentTranslation/contentTranslation";
import { waitForAuthInitialization } from "src/utils/auth/waitForAuthInitialization";
import { computed, ref, watch } from "vue";

export function useMappingDescriptions({
  conversationSlugId,
  analysis,
  enabled,
  refresh,
}: {
  conversationSlugId: () => string;
  analysis: () => AnalysisData | undefined;
  enabled: () => boolean;
  refresh: (signal: AbortSignal) => Promise<boolean>;
}) {
  const { requestMappingDescriptions } = useBackendContentTranslationApi();
  const auth = useAuthenticationStore();
  const language = useLanguageStore();
  const visibility = useDocumentVisibility();
  const manifest = computed(() => analysis()?.manifest);
  const descriptions = computed(() => manifest.value?.descriptions);
  const displayed = computed(
    () => analysis()?.groupDescriptionDisplay?.displayedLocale
  );
  const key = computed(() => {
    if (
      !enabled() ||
      visibility.value !== "visible" ||
      !descriptions.value ||
      displayed.value === language.displayLanguage
    )
      return;
    return JSON.stringify([
      conversationSlugId(),
      auth.userId,
      language.displayLanguage,
      descriptions.value.descriptionCursor,
    ]);
  });
  const attempts = new Map<string, number>();
  const sending = ref(false);
  const preparing = ref(false);
  const failed = ref(false);
  const needsCheck = ref(false);
  const remaining = ref(0);
  const timer = useTimeoutFn(
    () => {
      preparing.value = false;
      if (descriptions.value?.action === "generate") void check();
    },
    remaining,
    { immediate: false }
  );
  let controller: AbortController | undefined;

  function showProgress(id: string) {
    const deadline = attempts.get(id) || Date.now() + 30_000;
    attempts.set(id, deadline);
    remaining.value = deadline - Date.now();
    preparing.value = remaining.value > 0;
    if (preparing.value) timer.start();
  }

  async function check() {
    if (sending.value || !key.value) return;
    controller = new AbortController();
    const { signal } = controller;
    sending.value = true;
    needsCheck.value = true;
    try {
      const confirmed = await refresh(signal);
      if (!signal.aborted) needsCheck.value = !confirmed;
    } catch {
      if (!signal.aborted) failed.value = true;
    } finally {
      if (!signal.aborted) sending.value = false;
    }
  }

  async function submit() {
    const id = key.value;
    const target = descriptions.value;
    if (
      !id ||
      !target ||
      sending.value ||
      preparing.value ||
      target.action === "pending"
    )
      return;
    if (needsCheck.value) return await check();
    controller = new AbortController();
    const { signal } = controller;
    sending.value = true;
    failed.value = false;
    try {
      await waitForAuthInitialization();
      if (signal.aborted || key.value !== id) return;
      attempts.set(id, 0);
      const result = await requestMappingDescriptions({
        request: {
          audience: "participant",
          conversationSlugId: conversationSlugId(),
          descriptionCursor: target.descriptionCursor,
          checkpointSlugId: target.checkpointSlugId,
          analysisView: manifest.value?.analysisViewResolution.requestedView,
        },
        signal,
      });
      if (signal.aborted) return;
      if (result.status === "requested") {
        showProgress(id);
        if (target.action === "automatic") return;
      }
    } catch {
      if (signal.aborted) return;
      failed.value = true;
    } finally {
      if (!signal.aborted) sending.value = false;
    }
    if (!signal.aborted) await check();
  }

  watch(
    [key, () => descriptions.value?.action],
    ([id, action], _, cleanup) => {
      cleanup(() => {
        controller?.abort();
        timer.stop();
      });
      sending.value = false;
      preparing.value = false;
      failed.value = false;
      needsCheck.value = false;
      if (!id) return;
      if (action === "pending" || attempts.get(id)) showProgress(id);
      else if (action === "automatic" && !attempts.has(id)) void submit();
      else if (attempts.has(id) && action === "generate") void check();
    },
    { immediate: true }
  );

  return computed(() => {
    if (!key.value || displayed.value !== null) return;
    if (preparing.value) return { kind: "preparing" } as const;
    if (descriptions.value?.action === "generate")
      return {
        kind: "generate",
        sending: sending.value,
        failed: failed.value || needsCheck.value,
        submit,
      } as const;
    return undefined;
  });
}

export type MappingDescriptionControl = ReturnType<
  typeof useMappingDescriptions
>["value"];
