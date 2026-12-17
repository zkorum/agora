<template>
  <div v-if="scope !== undefined" class="text-caption">{{ t(scope) }}</div>
</template>

<script setup lang="ts">
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import type { SurveyAggregateRow } from "src/shared/types/zod";

import { surveyScopeTranslations } from "./SurveyScopeLabel.i18n";

defineProps<{ scope: SurveyAggregateRow["surveyScope"] }>();
const { t } = useComponentI18n(surveyScopeTranslations);
</script>
