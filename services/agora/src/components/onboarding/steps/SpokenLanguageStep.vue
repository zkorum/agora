<template>
  <DialogStepLayout :title="t('title')">
    <SpokenLanguageSelector @next="emit('close')" />

    <template #footer>
      <PrimeButton
        :label="t('closeButton')"
        class="close-button"
        @click="emit('close')"
      />
    </template>
  </DialogStepLayout>
</template>

<script setup lang="ts">
import Button from "primevue/button";
import SpokenLanguageSelector from "src/components/language/SpokenLanguageSelector.vue";
import DialogStepLayout from "src/components/onboarding/layouts/DialogStepLayout.vue";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";

import {
  type SpokenLanguageStepTranslations,
  spokenLanguageStepTranslations,
} from "./SpokenLanguageStep.i18n";

defineOptions({
  components: {
    PrimeButton: Button,
  },
});

const emit = defineEmits<{ (e: "close"): void }>();

const { t } = useComponentI18n<SpokenLanguageStepTranslations>(
  spokenLanguageStepTranslations
);
</script>

<style scoped lang="scss">
.close-button {
  width: 100%;
}
</style>
