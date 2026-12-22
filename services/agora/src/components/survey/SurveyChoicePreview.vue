<template>
  <details @toggle="togglePreview">
    <summary class="survey-preview__title">{{ t("preview") }}</summary>
    <SurveyChoiceInput
      v-if="open"
      v-model:selected-single-option-slug-id="single"
      v-model:selected-multi-option-slug-ids="multi"
      v-model:option-text-values="texts"
      :choice-display="
        'choiceDisplay' in question ? question.choiceDisplay : 'auto'
      "
      :options="preview.options"
      :select-option-label="preview.questionText"
      :is-multiple-selection="preview.multiple"
      :max-selections="preview.maxSelections"
      :is-required="preview.isRequired"
      :popup-bottom-boundary="undefined"
      :disabled="false"
      density="compact"
    />
  </details>
</template>

<script setup lang="ts">
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import type { ProjectSurveyQuestion } from "src/shared/projectSurvey";
import { isSingleChoice } from "src/shared/surveyChoice";
import type { SurveyQuestionConfig } from "src/shared/types/zod";
import { computed, ref, watch } from "vue";

import SurveyChoiceInput from "./SurveyChoiceInput.vue";
import { surveyWriteInTranslations } from "./surveyWriteIn.i18n";

const props = defineProps<{
  question: SurveyQuestionConfig | ProjectSurveyQuestion;
}>();
const { t } = useComponentI18n(surveyWriteInTranslations);
const open = ref(false);
const single = ref<string | null>(null);
const multi = ref<string[]>([]);
const texts = ref<Record<string, string>>({});
const preview = computed(() => {
  const { question } = props;
  const settings =
    "prompt" in question
      ? {
          questionText: question.prompt,
          isRequired: question.required,
          multiple: question.multiple,
          maxSelections: question.multiple ? question.maxSelections : 1,
        }
      : {
          questionText: question.questionText,
          isRequired: question.isRequired,
          multiple: !isSingleChoice(question.constraints),
          maxSelections: question.constraints.maxSelections,
        };
  return {
    ...settings,
    options: question.options.map((option, index) => ({
      label: "label" in option ? option.label : option.optionText,
      value: String(index),
      allowsText: option.allowsText === true,
    })),
  };
});

function togglePreview(event: Event) {
  if (event.currentTarget instanceof HTMLDetailsElement)
    open.value = event.currentTarget.open;
}

watch(
  [open, () => props.question],
  () => {
    single.value = null;
    multi.value = [];
    texts.value = {};
  },
  { deep: true }
);
</script>

<style scoped lang="scss">
.survey-preview__title {
  cursor: pointer;
  color: $primary;
  padding-block: 0.5rem;
}
</style>
