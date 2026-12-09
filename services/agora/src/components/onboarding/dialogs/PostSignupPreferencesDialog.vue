<template>
  <q-dialog
    :model-value="showPreferencesDialog"
    position="bottom"
    @update:model-value="handleDialogClose"
  >
    <ZKBottomDialogContainer>
      <SpokenLanguageStep @close="closePreferencesDialog" />
    </ZKBottomDialogContainer>
  </q-dialog>
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia";
import SpokenLanguageStep from "src/components/onboarding/steps/SpokenLanguageStep.vue";
import ZKBottomDialogContainer from "src/components/ui-library/ZKBottomDialogContainer.vue";
import { useOnboardingPreferencesStore } from "src/stores/onboarding/preferences";

const { showPreferencesDialog } = storeToRefs(useOnboardingPreferencesStore());
const { closePreferencesDialog } = useOnboardingPreferencesStore();

const handleDialogClose = (value: boolean): void => {
  if (!value) {
    closePreferencesDialog();
  }
};
</script>
