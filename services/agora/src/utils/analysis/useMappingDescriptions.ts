import { useDocumentVisibility, useTimeoutFn } from "@vueuse/core";
import {
  createOpinionGroupFallbackGrace,
  OPINION_GROUP_DESCRIPTION_FEEDBACK_MS,
  type OpinionGroupDescriptionAttempt,
  opinionGroupDescriptionIntent,
} from "src/shared/opinionGroupDescriptions";
import { useAuthenticationStore } from "src/stores/authentication";
import { useLanguageStore } from "src/stores/language";
import type { AnalysisData } from "src/utils/api/comment/comment";
import {
  mappingRequestFailure,
  useBackendContentTranslationApi,
} from "src/utils/api/contentTranslation/contentTranslation";
import { waitForAuthInitialization } from "src/utils/auth/waitForAuthInitialization";
import { computed, reactive, ref, watch } from "vue";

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
  const view = computed(
    () => manifest.value?.analysisViewResolution.requestedView
  );
  const scope = computed(() =>
    JSON.stringify([
      conversationSlugId(),
      auth.userId,
      language.displayLanguage,
      view.value,
      analysis()?.frameKey?.mode,
      descriptions.value?.checkpointSlugId,
    ])
  );
  const live = computed(
    () =>
      analysis()?.frameKey?.mode === "live" &&
      !manifest.value?.conversationViewSnapshot?.isClosed &&
      !descriptions.value?.checkpointSlugId
  );
  const key = computed(() => {
    if (
      !enabled() ||
      visibility.value !== "visible" ||
      !descriptions.value ||
      displayed.value === language.displayLanguage ||
      manifest.value?.analysisViewResolution.resolvedBy ===
        "unavailable_fixed_count"
    )
      return;
    return JSON.stringify([scope.value, descriptions.value.descriptionCursor]);
  });
  const activated = new Set<string>();
  const attempts = reactive(new Map<string, OpinionGroupDescriptionAttempt>());
  const sending = ref<ReturnType<typeof intent>>();
  const preparingFor = ref<string>();
  const preparing = computed(
    () => !!key.value && preparingFor.value === key.value
  );
  const limited = ref(false);
  const retryAfterMs = ref(60_000);
  const cooldown = useTimeoutFn(
    () => {
      limited.value = false;
    },
    retryAfterMs,
    { immediate: false }
  );
  let controller: AbortController | undefined;

  function intent(id: string) {
    const action = descriptions.value?.action;
    if (!action) return;
    return opinionGroupDescriptionIntent({
      action,
      activated: live.value && activated.has(scope.value),
      attempt: attempts.get(id),
    });
  }

  async function submit() {
    const id = key.value;
    const target = descriptions.value;
    if (!id || !target || sending.value || preparing.value || limited.value)
      return;
    const next = intent(id);
    if (!next) return;
    const request = new AbortController();
    controller = request;
    const { signal } = request;
    const current = () => !signal.aborted && id === key.value;
    sending.value = next;
    try {
      if (next !== "check") {
        const shouldRefresh = await requestWork({ id, signal, target });
        if (!shouldRefresh || !current()) return;
      }
      await refresh(signal);
    } finally {
      if (controller === request) sending.value = undefined;
    }
  }

  async function requestWork({
    id,
    signal,
    target,
  }: {
    id: string;
    signal: AbortSignal;
    target: NonNullable<typeof descriptions.value>;
  }) {
    const current = () => !signal.aborted && id === key.value;
    try {
      await waitForAuthInitialization();
      if (!current()) return false;
      attempts.set(id, "uncertain");
      const result = await requestMappingDescriptions({
        request: {
          audience: "participant",
          conversationSlugId: conversationSlugId(),
          descriptionCursor: target.descriptionCursor,
          checkpointSlugId: target.checkpointSlugId,
          analysisView: view.value,
        },
        signal,
      });
      if (!current()) return false;
      if (target.action === "generate" && live.value)
        activated.add(scope.value);
      attempts.set(id, Date.now() + OPINION_GROUP_DESCRIPTION_FEEDBACK_MS);
      return result.status === "available" || target.action === "generate";
    } catch (error) {
      if (!current()) return false;
      const failure = mappingRequestFailure(error);
      attempts.set(id, failure === "uncertain" ? "uncertain" : "retry");
      if (typeof failure === "object") {
        retryAfterMs.value = failure.retryAfterMs;
        limited.value = true;
        cooldown.start();
        return false;
      }
      return true;
    }
  }

  watch(
    [key, () => descriptions.value?.action],
    ([id, action], _, cleanup) => {
      cleanup(() => controller?.abort());
      sending.value = undefined;
      if (!id) return;
      if (action === "pending" && typeof attempts.get(id) !== "number")
        attempts.set(id, Date.now() + OPINION_GROUP_DESCRIPTION_FEEDBACK_MS);
      if (intent(id) === "automatic") {
        if (limited.value) attempts.set(id, "retry");
        else void submit();
      }
    },
    { immediate: true }
  );

  watch(
    [key, () => key.value && attempts.get(key.value)],
    ([id, deadline], _, cleanup) => {
      const remaining =
        typeof deadline === "number" ? deadline - Date.now() : 0;
      preparingFor.value = remaining > 0 ? id : undefined;
      if (!preparing.value) return;
      const timer = setTimeout(() => {
        preparingFor.value = undefined;
        if (descriptions.value?.action !== "pending") void submit();
      }, remaining);
      cleanup(() => clearTimeout(timer));
    },
    { immediate: true }
  );

  const grace = createOpinionGroupFallbackGrace(reactive(new Set<string>()));
  const labels = computed(() => analysis()?.groupLabels?.labels);
  const hiddenFallbackLabels = computed(() => {
    const hidden = Object.entries(labels.value ?? {}).filter(
      ([, label]) => label && grace.hidden({ scope: scope.value, label })
    );
    return hidden.length ? Object.fromEntries(hidden) : undefined;
  });
  watch(
    [scope, labels, () => !!key.value && attempts.get(key.value) === "retry"],
    ([id, current, unavailable], _, cleanup) => {
      cleanup(grace.observe({ scope: id, labels: current ?? {}, unavailable }));
    },
    { immediate: true }
  );

  const control = computed(() => {
    const id = key.value;
    if (!id) return;
    if (preparing.value || sending.value === "automatic")
      return displayed.value === null
        ? ({ kind: "preparing" } as const)
        : undefined;
    const next = sending.value ?? intent(id);
    if (next === "automatic") return;
    return {
      kind: "generate",
      sending: !!sending.value,
      limited: limited.value,
      failed: next !== "generate",
      submit,
    } as const;
  });
  return { control, hiddenFallbackLabels };
}

export type MappingDescriptionControl = ReturnType<
  typeof useMappingDescriptions
>["control"]["value"];
