<template>
  <StepperLayout
    fixed-navigation
    :submit-call-back="handleContinue"
    :current-step="1"
    :total-steps="1"
    :enable-next-button="!isSaving"
    :show-next-button="true"
    :show-loading-button="isSaving"
    :show-stepper="false"
  >
    <template #header>
      <InfoHeader
        :title="title"
        :description="description"
        icon-name="mdi-email-outline"
      />
    </template>

    <template #body>
      <ConversationUpdateOnboardingConsent
        v-if="showConversationUpdatesPreference"
        v-model="conversationUpdatesChecked"
        :scope-kind="scopeKind"
        :disabled="isSaving"
      />
    </template>
  </StepperLayout>
</template>

<script setup lang="ts">
import ConversationUpdateOnboardingConsent from "src/components/conversationUpdates/ConversationUpdateOnboardingConsent.vue";
import type { ConversationUpdateScopeSummary } from "src/components/conversationUpdates/conversationUpdateTypes";
import StepperLayout from "src/components/onboarding/layouts/StepperLayout.vue";
import InfoHeader from "src/components/onboarding/ui/InfoHeader.vue";

defineProps<{
  title: string;
  description: string;
  showConversationUpdatesPreference: boolean;
  scopeKind: ConversationUpdateScopeSummary["kind"];
  isSaving: boolean;
}>();

const emit = defineEmits<{
  continue: [];
}>();

const conversationUpdatesChecked = defineModel<boolean>(
  "conversationUpdatesChecked",
  { required: true }
);

function handleContinue(): void {
  emit("continue");
}
</script>
