<template>
  <q-checkbox
    :model-value="enabled === true"
    dense
    :label="t('allow')"
    :aria-label="`${t('allow')} · ${optionLabel}`"
    :disable="disabled"
    @update:model-value="(value) => (enabled = value === true)"
  />
  <ZKInfoBanner
    v-if="previouslyEnabled && !enabled"
    :message="t('clearWarning')"
    role="alert"
  />
</template>

<script setup lang="ts">
import ZKInfoBanner from "src/components/ui-library/ZKInfoBanner.vue";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";

import { surveyWriteInTranslations } from "./surveyWriteIn.i18n";

defineProps<{
  optionLabel: string;
  previouslyEnabled: boolean;
  disabled: boolean;
}>();
const enabled = defineModel<boolean | undefined>({ required: true });
const { t } = useComponentI18n(surveyWriteInTranslations);
</script>
