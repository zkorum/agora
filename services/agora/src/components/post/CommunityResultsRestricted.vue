<template>
  <div role="status" class="q-pa-lg text-center">
    <q-icon name="mdi-lock-outline" size="1.5rem" class="q-mb-sm" />
    <div>{{ t("message") }}</div>
  </div>
</template>

<script setup lang="ts">
import { useComponentI18n } from "src/composables/ui/useComponentI18n";

import {
  type CommunityResultsRestrictedTranslations,
  communityResultsRestrictedTranslations,
} from "./CommunityResultsRestricted.i18n";

const { t } = useComponentI18n<CommunityResultsRestrictedTranslations>(
  communityResultsRestrictedTranslations
);
</script>
