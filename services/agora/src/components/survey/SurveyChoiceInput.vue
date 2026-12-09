<template>
  <div
    class="choice-input"
    :class="{ 'choice-input--spaced': usesDropdown || isMultipleSelection }"
  >
    <ZKSelect
      v-if="usesDropdown"
      :model-value="dropdownModelValue"
      :clearable="!isRequired"
      :label="selectOptionLabel"
      :options="options"
      :searchable="true"
      :multiple="isMultipleSelection"
      :use-chips="isMultipleSelection"
      :counter="isMultipleSelection"
      :max-values="maxSelections"
      :popup-bottom-boundary="popupBottomBoundary"
      @update:model-value="handleDropdownUpdate"
    />
    <template v-else>
      <div v-for="option in options" :key="option.value">
        <q-checkbox
          v-if="isMultipleSelection"
          class="choice-input__checkbox"
          :model-value="selectedMultiOptionSlugIds.includes(option.value)"
          :label="option.label"
          :dense="props.density === 'compact'"
          @update:model-value="
            (selected) =>
              handleMultiToggle({
                optionSlugId: option.value,
                selected: selected === true,
              })
          "
        />
        <SurveySelectableOption
          v-else
          :label="option.label"
          :selected="selectedSingleOptionSlugId === option.value"
          :density="props.density"
          @select="handleSingleSelect({ optionSlugId: option.value })"
        />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { SurveyChoiceDisplay } from "src/shared/types/zod";
import { shouldUseSurveyChoiceDropdown } from "src/utils/survey/config";
import { computed } from "vue";

import ZKSelect from "../ui-library/ZKSelect.vue";
import SurveySelectableOption from "./SurveySelectableOption.vue";

interface ChoiceOption {
  label: string;
  value: string;
}

const props = withDefaults(
  defineProps<{
    choiceDisplay: SurveyChoiceDisplay;
    isMultipleSelection: boolean;
    isRequired: boolean;
    options: readonly ChoiceOption[];
    selectedSingleOptionSlugId: string | null;
    selectedMultiOptionSlugIds: readonly string[];
    selectOptionLabel: string;
    maxSelections: number | undefined;
    popupBottomBoundary: HTMLElement | undefined;
    density?: "comfortable" | "compact";
  }>(),
  {
    density: "comfortable",
  }
);

const emit = defineEmits<{
  "update:selectedSingleOptionSlugId": [value: string | null];
  "update:selectedMultiOptionSlugIds": [value: string[]];
}>();
const usesDropdown = computed(() => {
  return shouldUseSurveyChoiceDropdown({
    choiceDisplay: props.choiceDisplay,
    optionCount: props.options.length,
  });
});

const dropdownModelValue = computed<string | string[] | null>(() => {
  if (props.isMultipleSelection) {
    return [...props.selectedMultiOptionSlugIds];
  }

  return props.selectedSingleOptionSlugId;
});

function handleSingleSelect({ optionSlugId }: { optionSlugId: string }): void {
  if (!props.isRequired && props.selectedSingleOptionSlugId === optionSlugId) {
    emit("update:selectedSingleOptionSlugId", null);
    return;
  }

  emit("update:selectedSingleOptionSlugId", optionSlugId);
}

function handleMultiToggle({
  optionSlugId,
  selected,
}: {
  optionSlugId: string;
  selected: boolean;
}): void {
  const selection = new Set(props.selectedMultiOptionSlugIds);
  if (selected) selection.add(optionSlugId);
  else selection.delete(optionSlugId);
  emit("update:selectedMultiOptionSlugIds", [...selection]);
}

function handleDropdownUpdate(value: string | string[] | null): void {
  if (props.isMultipleSelection) {
    emit(
      "update:selectedMultiOptionSlugIds",
      Array.isArray(value) ? value : []
    );
    return;
  }

  emit(
    "update:selectedSingleOptionSlugId",
    Array.isArray(value) ? null : value
  );
}
</script>

<style scoped lang="scss">
.choice-input {
  display: flex;
  flex-direction: column;
}

.choice-input--spaced {
  gap: 0.75rem;
}

.choice-input__checkbox {
  min-height: 2.25rem;
  width: 100%;
}
</style>
