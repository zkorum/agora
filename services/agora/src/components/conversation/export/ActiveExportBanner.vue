<template>
  <ZKInfoBanner
    :message="t('message')"
    :link="{
      label: t('viewStatus'),
      to: {
        name: '/conversation/[conversationSlugId]/export.[exportId]',
        params: { conversationSlugId, exportId: exportSlugId },
      },
    }"
  />
</template>

<script setup lang="ts">
import ZKInfoBanner from "src/components/ui-library/ZKInfoBanner.vue";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";

import {
  type ActiveExportBannerTranslations,
  activeExportBannerTranslations,
} from "./ActiveExportBanner.i18n";

interface Props {
  exportSlugId: string;
  conversationSlugId: string;
}

defineProps<Props>();

const { t } = useComponentI18n<ActiveExportBannerTranslations>(
  activeExportBannerTranslations
);
</script>
