<template>
  <div class="history-section">
    <AsyncStateHandler
      :query="props.exportHistoryQuery"
      :is-empty="exportSettingsItems.length === 0"
      :config="{
        loading: { text: t('loadingExports') },
        empty: { text: t('noExportsYet') },
        error: { title: t('errorLoadingExports') },
      }"
    >
      <ListSection
        v-if="exportSettingsItems.length > 0"
        :settings-item-list="exportSettingsItems"
      />
      <p v-else>{{ t("noExportsYet") }}</p>
    </AsyncStateHandler>
  </div>
</template>

<script setup lang="ts">
import type { UseQueryReturnType } from "@tanstack/vue-query";
import AsyncStateHandler from "src/components/ui/AsyncStateHandler.vue";
import ListSection from "src/components/ui-library/ListSection.vue";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { useLocalizedDateTimeFormatter } from "src/composables/ui/useLocalizedDateTime";
import type { GetConversationExportHistoryResponse } from "src/shared/types/dto";
import type { SettingsNavigationItem } from "src/utils/component/settings/settings";
import { computed } from "vue";

import {
  type ExportHistoryListTranslations,
  exportHistoryListTranslations,
} from "./ExportHistoryList.i18n";
import { exportStatusViewTranslations } from "./ExportStatusView.i18n";

interface Props {
  conversationSlugId: string;
  exportHistoryQuery: UseQueryReturnType<
    GetConversationExportHistoryResponse,
    Error
  >;
}

const props = defineProps<Props>();

const { t } = useComponentI18n<ExportHistoryListTranslations>(
  exportHistoryListTranslations
);
const { t: statusText } = useComponentI18n(exportStatusViewTranslations);
const formatDateTime = useLocalizedDateTimeFormatter();

const exportSettingsItems = computed<SettingsNavigationItem[]>(() =>
  (props.exportHistoryQuery.data.value ?? []).map((item) => ({
    type: "navigation",
    key: item.exportSlugId,
    label: formatDateTime(item.createdAt),
    value: statusText(`status_${item.status}`),
    to: {
      name: "/conversation/[conversationSlugId]/export.[exportId]",
      params: {
        conversationSlugId: props.conversationSlugId,
        exportId: item.exportSlugId,
      },
    },
  }))
);
</script>

<style scoped lang="scss">
.history-section {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
</style>
