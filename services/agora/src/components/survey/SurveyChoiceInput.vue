<template>
  <div
    class="choice-input"
    :class="{ 'choice-input--spaced': usesDropdown || isMultipleSelection }"
  >
    <ZKSelect
      v-if="usesDropdown"
      class="choice-input__select"
      :class="{
        'choice-input__select--wrap':
          visibleOptions.length === 1 && selectedIds.size === 1,
      }"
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
      :disable="disabled"
      @update:model-value="handleDropdownUpdate"
      @popup-show="handleDropdownShow"
      @popup-hide="handleDropdownHide"
    />
    <div v-for="option in visibleOptions" :key="option.value">
      <q-checkbox
        v-if="!usesDropdown && isMultipleSelection"
        class="choice-input__checkbox"
        :model-value="option.selected"
        :disable="disabled"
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
        v-else-if="!usesDropdown"
        :label="option.label"
        :disabled="disabled"
        :selected="option.selected"
        :density="props.density"
        @select="handleSingleSelect({ optionSlugId: option.value })"
      />
      <div
        v-if="option.showText"
        :id="`${inputId}-field-${option.value}`"
        ref="textFields"
        class="choice-input__text"
        :class="{ 'choice-input__text--nested': !usesDropdown }"
      >
        <label
          v-if="usesDropdown && selectedIds.size > 1"
          :for="`${inputId}-${option.value}`"
          class="choice-input__option-label"
        >
          <bdi>{{ option.label }}</bdi>
        </label>
        <q-input
          class="choice-input__write-in"
          :for="`${inputId}-${option.value}`"
          :label="t('label')"
          :aria-label="`${t('label')} – ${option.label}`"
          :model-value="option.text"
          outlined
          stack-label
          autogrow
          counter
          type="textarea"
          v-bind="{ dir: 'auto' }"
          :maxlength="MAX_LENGTH_SURVEY_WRITE_IN"
          :disable="disabled"
          :error="!isPostgresText(option.text)"
          :error-message="t('invalid')"
          @update:model-value="
            (value) =>
              (optionTextValues = {
                ...optionTextValues,
                [option.value]: String(value ?? ''),
              })
          "
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { isPostgresText, MAX_LENGTH_SURVEY_WRITE_IN } from "src/shared/shared";
import type { SurveyChoiceDisplay } from "src/shared/types/zod";
import { getSurveyWriteIn } from "src/utils/survey/answer";
import { shouldUseSurveyChoiceDropdown } from "src/utils/survey/config";
import { computed, useId, useTemplateRef, watch } from "vue";

import ZKSelect from "../ui-library/ZKSelect.vue";
import SurveySelectableOption from "./SurveySelectableOption.vue";
import {
  type SurveyWriteInTranslations,
  surveyWriteInTranslations,
} from "./surveyWriteIn.i18n";

interface ChoiceOption {
  label: string;
  value: string;
  allowsText: boolean;
}

const props = withDefaults(
  defineProps<{
    choiceDisplay: SurveyChoiceDisplay;
    isMultipleSelection: boolean;
    isRequired: boolean;
    disabled: boolean;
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
const optionTextValues = defineModel<Record<string, string>>(
  "optionTextValues",
  { required: true }
);
const { t } = useComponentI18n<SurveyWriteInTranslations>(
  surveyWriteInTranslations
);
const inputId = useId();
const textFields = useTemplateRef<HTMLElement[]>("textFields");
let dropdownOpen = false;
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

const selectedIds = computed(
  () =>
    new Set(
      props.isMultipleSelection
        ? props.selectedMultiOptionSlugIds
        : props.selectedSingleOptionSlugId === null
          ? []
          : [props.selectedSingleOptionSlugId]
    )
);

const visibleOptions = computed(() => {
  const options = props.options.map((option) => {
    const selected = selectedIds.value.has(option.value);
    const showText = option.allowsText && selected;
    const text = showText
      ? (getSurveyWriteIn({
          values: optionTextValues.value,
          optionSlugId: option.value,
        }) ?? "")
      : "";
    return { ...option, selected, showText, text };
  });
  return usesDropdown.value
    ? options.filter((option) => option.showText)
    : options;
});

let pendingReveal: string | undefined;
function revealOptionText() {
  if (pendingReveal === undefined) return;
  const field = textFields.value?.find(
    (element) => element.id === `${inputId}-field-${pendingReveal}`
  );
  pendingReveal = undefined;
  field?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function handleDropdownShow() {
  dropdownOpen = true;
}
function handleDropdownHide() {
  dropdownOpen = false;
  revealOptionText();
}
watch(
  selectedIds,
  (selected, previous) => {
    const values = Object.entries(optionTextValues.value);
    if (values.some(([id]) => !selected.has(id))) {
      optionTextValues.value = Object.fromEntries(
        values.filter(([id]) => selected.has(id))
      );
    }
    const added = props.options.find(
      (option) =>
        option.allowsText &&
        selected.has(option.value) &&
        !previous.has(option.value)
    );
    if (added) pendingReveal = added.value;
    if (!dropdownOpen && pendingReveal) revealOptionText();
  },
  { flush: "post" }
);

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

.choice-input__select,
.choice-input__write-in {
  // Quasar scales a 133%-wide floating label down to fit the field.
  overflow-x: clip;
}

.choice-input__select--wrap :deep(.q-field__native .ellipsis) {
  white-space: normal;
  overflow-wrap: anywhere;
}

.choice-input__select--wrap :deep(.q-chip) {
  height: auto;
}

.choice-input__text {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.35rem;
  overflow-wrap: anywhere;
  scroll-margin-block: 0.75rem;
}

.choice-input__text--nested {
  margin-inline-start: 2.225rem;
}

.choice-input__option-label {
  color: $ink-dark;
  font-weight: 500;
}

.choice-input__write-in :deep(.q-field__control) {
  border-radius: 16px;
  background: $color-background-default;
}

.choice-input__write-in:not(.q-field--error):not(.q-field--disabled)
  :deep(.q-field__control::before) {
  border-color: rgba($primary, 0.38);
}

.choice-input__write-in :deep(.q-field__native) {
  color: $ink-dark;
  line-height: 1.4;
}

.choice-input__checkbox {
  min-height: 2.25rem;
  width: 100%;
}
</style>
