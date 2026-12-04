<template>
  <div>
    <Teleport v-if="isActive" to="#page-header">
      <StandardMenuBar
        :title="t('pageTitle')"
        :center-content="true"
        :fallback-route="`/conversation/${conversationSlugId}/`"
      />
    </Teleport>

    <PullToRefresh @refresh="handleRefresh">
      <WidthWrapper :enable="true">
        <div class="export-page">
          <template v-if="isExportPageAvailable">
            <!-- Active Export Banner -->
            <ActiveExportBanner
              v-if="readinessQuery.data.value?.status === 'active'"
              :export-slug-id="readinessQuery.data.value.exportSlugId"
              :conversation-slug-id="conversationSlugId"
            />

            <!-- Cooldown Banner -->
            <CooldownBanner
              v-if="readinessQuery.data.value?.status === 'cooldown'"
              :cooldown-ends-at="
                readinessQuery.data.value.cooldownEndsAt.toISOString()
              "
              :last-export-slug-id="readinessQuery.data.value.lastExportSlugId"
              :conversation-slug-id="conversationSlugId"
            />
          </template>

          <AsyncStateHandler
            :query="conversationQuery"
            :config="{
              error: { title: t('conversationLoadError') },
            }"
          >
            <SpaLink
              v-if="conversationQuery.data.value"
              :to="{
                name: '/conversation/[postSlugId]/',
                params: { postSlugId: conversationSlugId },
              }"
              :aria-label="t('viewConversation')"
            >
              <TranslatedPostContent
                :extended-post-data="
                  conversationQuery.data.value.conversationData
                "
                :initial-display-content="
                  conversationQuery.data.value.displayContent
                "
                :compact-mode="true"
              />
            </SpaLink>
          </AsyncStateHandler>

          <template v-if="isExportPageAvailable">
            <section class="export-actions">
              <p class="page-description">
                {{ t("pageDescription") }}
              </p>

              <fieldset>
                <legend>{{ t("format") }}</legend>
                <label
                  ><input v-model="format" type="radio" value="xlsx" />
                  {{ t("spreadsheet") }} (.xlsx)</label
                >
                <label
                  ><input v-model="format" type="radio" value="parquet" />
                  {{ t("dataPackage") }} (Parquet)</label
                >
              </fieldset>
              <label v-if="canIncludeVotes">
                <input v-model="includeVotes" type="checkbox" />
                {{ t("includeVotes") }}
              </label>
              <RequestExportButton
                :disabled="
                  readinessQuery.data.value?.status !== 'ready' ||
                  requestExportMutation.isPending.value
                "
                :aria-label="t('requestExportAriaLabel')"
                @request="handleRequestExport"
              />
            </section>

            <section
              class="export-history-section"
              aria-labelledby="previous-exports-heading"
            >
              <h2 id="previous-exports-heading" class="section-title">
                {{ t("previousExports") }}
              </h2>
              <ExportHistoryList
                :conversation-slug-id="conversationSlugId"
                :export-history-query="exportHistoryQuery"
              />
            </section>
          </template>
        </div>
      </WidthWrapper>
    </PullToRefresh>
  </div>
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia";
import ActiveExportBanner from "src/components/conversation/export/ActiveExportBanner.vue";
import CooldownBanner from "src/components/conversation/export/CooldownBanner.vue";
import ExportHistoryList from "src/components/conversation/export/ExportHistoryList.vue";
import RequestExportButton from "src/components/conversation/export/RequestExportButton.vue";
import { StandardMenuBar } from "src/components/navigation/header/variants";
import WidthWrapper from "src/components/navigation/WidthWrapper.vue";
import TranslatedPostContent from "src/components/post/display/TranslatedPostContent.vue";
import AsyncStateHandler from "src/components/ui/AsyncStateHandler.vue";
import PullToRefresh from "src/components/ui/PullToRefresh.vue";
import SpaLink from "src/components/ui-library/SpaLink.vue";
import { usePageLayout } from "src/composables/layout/usePageLayout";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { isNetworkOffline } from "src/composables/useNetworkStatus";
import type { RequestConversationExportRequest } from "src/shared/types/dto";
import { useAuthenticationStore } from "src/stores/authentication";
import {
  useExportHistoryQuery,
  useExportReadinessQuery,
  useRequestExportMutation,
} from "src/utils/api/conversationExport/useConversationExportQueries";
import { useConversationQuery } from "src/utils/api/post/useConversationQuery";
import { processEnv } from "src/utils/processEnv";
import { getSingleRouteParam } from "src/utils/router/params";
import { useNotify } from "src/utils/ui/notify";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import {
  type ExportPageTranslations,
  exportPageTranslations,
} from "./export.i18n";

const { isActive } = usePageLayout({
  enableFooter: false,
  addBottomPadding: true,
});

const { t } = useComponentI18n<ExportPageTranslations>(exportPageTranslations);
const router = useRouter();
const { showNotifyMessage } = useNotify();

const authStore = useAuthenticationStore();
const { isAuthInitialized, isGuestOrLoggedIn } = storeToRefs(authStore);

const route = useRoute();
const conversationSlugId = computed(() => {
  return getSingleRouteParam(route.params.conversationSlugId);
});

// Redirect if export feature is disabled
if (processEnv.VITE_EXPORT_CONVOS_ENABLED === "false") {
  showNotifyMessage(t("exportFeatureDisabled"));
  void router.replace({
    name: "/conversation/[postSlugId]/",
    params: { postSlugId: conversationSlugId.value },
  });
}

const conversationQuery = useConversationQuery({
  conversationSlugId: conversationSlugId,
  enabled: computed(() => isAuthInitialized.value && isGuestOrLoggedIn.value),
});

const isPrioritizationConversation = computed(() => {
  return (
    conversationQuery.data.value?.conversationData.metadata.conversationType ===
    "ranking"
  );
});

const isExportPageAvailable = computed(
  () =>
    isAuthInitialized.value &&
    isGuestOrLoggedIn.value &&
    conversationQuery.data.value !== undefined &&
    !isPrioritizationConversation.value
);

watch(
  isPrioritizationConversation,
  (isPrioritization) => {
    if (!isPrioritization) {
      return;
    }

    showNotifyMessage(t("errorUnsupportedConversationType"));
    void router.replace({
      name: "/conversation/[postSlugId]/",
      params: { postSlugId: conversationSlugId.value },
    });
  },
  { immediate: true }
);

const exportHistoryQuery = useExportHistoryQuery({
  conversationSlugId,
  enabled: isExportPageAvailable,
});

const readinessQuery = useExportReadinessQuery({
  conversationSlugId,
  enabled: isExportPageAvailable,
});

const requestExportMutation = useRequestExportMutation();
const format =
  ref<NonNullable<RequestConversationExportRequest["options"]>["format"]>(
    "xlsx"
  );
const includeVotes = ref(false);
const canIncludeVotes = computed(
  () =>
    conversationQuery.data.value?.conversationData.interaction
      .conversationCapabilities.canEdit === true
);
watch([conversationSlugId, canIncludeVotes], () => {
  includeVotes.value = false;
});

function handleRefresh(done: () => void): void {
  if (isNetworkOffline.value) {
    done();
    return;
  }

  const minDelay = new Promise((resolve) => setTimeout(resolve, 500));

  const refreshPromises: Promise<unknown>[] = [
    conversationQuery.refetch(),
    minDelay,
  ];

  if (isExportPageAvailable.value) {
    refreshPromises.push(
      exportHistoryQuery.refetch(),
      readinessQuery.refetch()
    );
  }

  void Promise.all(refreshPromises).finally(() => {
    done();
  });
}

async function handleRequestExport(): Promise<void> {
  const submittedSlug = conversationSlugId.value;
  try {
    const result = await requestExportMutation.mutateAsync({
      conversationSlugId: submittedSlug,
      options: {
        format: format.value,
        includeVotes: canIncludeVotes.value && includeVotes.value,
      },
    });
    if (!isActive.value || conversationSlugId.value !== submittedSlug) return;

    // Handle failure responses (success: false)
    if (!result.success) {
      // Map reason to i18n key
      const reasonMessages: Record<typeof result.reason, string> = {
        active_export_in_progress: t("errorActiveExportInProgress"),
        conversation_not_found: t("errorConversationNotFound"),
        no_opinions: t("errorNoOpinions"),
        unsupported_conversation_type: t("errorUnsupportedConversationType"),
      };
      showNotifyMessage(reasonMessages[result.reason]);
      return;
    }

    // Handle cooldown response (success: true, but cooldown active)
    if (result.status === "cooldown_active") {
      // Calculate remaining time
      const remainingMs = result.cooldownEndsAt.getTime() - Date.now();
      const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));

      // Format duration message with manual placeholder replacement
      let message: string;
      if (remainingSeconds < 60) {
        message = t("exportCooldownSeconds").replace(
          "{seconds}",
          String(remainingSeconds)
        );
      } else {
        const minutes = Math.ceil(remainingSeconds / 60);
        message = t("exportCooldownMinutes").replace(
          "{minutes}",
          String(minutes)
        );
      }

      showNotifyMessage(message);
      return;
    }

    includeVotes.value = false;
    // Navigate to export status page
    await router.push({
      name: "/conversation/[conversationSlugId]/export.[exportId]",
      params: {
        conversationSlugId: conversationSlugId.value,
        exportId: result.exportSlugId,
      },
    });
  } catch {
    if (isActive.value && conversationSlugId.value === submittedSlug)
      showNotifyMessage(t("exportRequestError"));
  }
}
</script>

<style scoped lang="scss">
.export-page {
  display: flex;
  flex-direction: column;
  gap: 2rem;
  padding: 1rem 0;
}

.export-actions {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.page-description {
  font-size: 1rem;
  color: $color-text-strong;
  line-height: 1.5;
  margin: 0;
}

.export-history-section {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin-top: 1rem;
}

.section-title {
  font-size: 1.25rem;
  font-weight: var(--font-weight-semibold);
  color: $color-text-strong;
  margin: 0;
}
</style>
