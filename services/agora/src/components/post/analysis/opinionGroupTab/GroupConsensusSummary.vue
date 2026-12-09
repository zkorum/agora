<template>
  <div>
    <div class="container">
      <div><img src="/images/icons/stars.svg" class="iconStyle" /></div>
      <div class="messageBody">
        <div class="titleBar">
          <div class="titleString">{{ title }}</div>

          <AnalysisActionButton
            v-if="showLearnMore"
            type="learnMore"
            @action-click="showInformationDialog = true"
          />
        </div>
        <div>
          {{ props.summary }}
        </div>
      </div>
    </div>

    <q-dialog v-model="showInformationDialog" position="bottom">
      <ZKBottomDialogContainer :title="t('aiSummaryTitle')">
        <div>
          {{ summaryLearnMoreDescription }}
        </div>
      </ZKBottomDialogContainer>
    </q-dialog>
  </div>
</template>

<script setup lang="ts">
import ZKBottomDialogContainer from "src/components/ui-library/ZKBottomDialogContainer.vue";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { computed, ref } from "vue";

import AnalysisActionButton from "../common/AnalysisActionButton.vue";
import {
  type GroupConsensusSummaryTranslations,
  groupConsensusSummaryTranslations,
} from "./GroupConsensusSummary.i18n";

const props = defineProps<{
  showLearnMore: boolean;
  summary: string;
  title: string | undefined;
  summaryState: "available" | "pending";
}>();

const { t } = useComponentI18n<GroupConsensusSummaryTranslations>(
  groupConsensusSummaryTranslations
);

const title = computed(() => props.title ?? t("groupSummaryTitle"));

const summaryLearnMoreDescription = computed(() =>
  props.summaryState === "pending"
    ? t("aiSummaryPendingDescription")
    : t("aiSummaryDescription")
);

const showInformationDialog = ref(false);
</script>

<style lang="scss" scoped>
.container {
  display: grid;
  grid-template-columns: min-content 1fr;
  grid-template-rows: 1fr;
  gap: 0px 1rem;
  grid-template-areas: ". .";
  margin-top: 12px;
  padding-top: 16px;
  padding-bottom: 16px;
}

.iconStyle {
  width: 1.5rem;
}

.titleBar {
  display: flex;
  gap: 1rem;
  justify-content: space-between;
}

.titleString {
  font-size: 1rem;
  font-weight: var(--font-weight-medium);
}

.messageBody {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

</style>
