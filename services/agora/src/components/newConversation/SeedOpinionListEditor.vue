<template>
  <div class="seed-editor">
    <p class="shortcut-hint">{{ t("addStatementShortcut") }}</p>
    <div class="add-row">
      <div class="add-actions">
        <slot name="actions" />
        <ConversationControlButton
          v-if="!atMappingLimit"
          :label="t('addOpinion')"
          icon="pi pi-plus"
          :show-border="false"
          icon-position="left"
          :disabled="disabled"
          @click="addItem"
        />
      </div>
      <span class="statement-count">
        {{ items.length
        }}<template v-if="validationMode === 'opinion'"
          >/{{ MAX_SEED_OPINIONS_PER_SUBMISSION }}</template
        >
      </span>
    </div>
    <div v-for="item in items" :key="item.id" class="seed-item">
      <SeedOpinionItem
        :ref="(el) => setItemRef({ el, id: item.id })"
        :model-value="item.content"
        :max-length="getRichTextCharacterLimit(validationMode)"
        :error-message="errors[item.id]"
        :is-active="activeId === item.id"
        :disabled="disabled"
        @update:model-value="(content) => updateItem({ id: item.id, content })"
        @focus="activeId = item.id"
        @blur="activeId = undefined"
        @add-next="addItem"
        @remove="removeItem(item.id)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { MAX_SEED_OPINIONS_PER_SUBMISSION } from "src/shared/seedOpinions";
import { getRichTextCharacterLimit } from "src/shared/shared";
import type { SeedOpinionValidationFailure } from "src/shared/types/dto";
import { validateSeedOpinionAdditions } from "src/shared/utils/seedOpinions";
import {
  type ComponentPublicInstance,
  computed,
  nextTick,
  ref,
  watch,
} from "vue";

import ConversationControlButton from "./ConversationControlButton.vue";
import SeedOpinionItem from "./SeedOpinionItem.vue";
import { seedOpinionsTranslations } from "./SeedOpinions.i18n";
import { useSeedOpinionValidationMessages } from "./useSeedOpinionValidationMessages";

const props = defineProps<{
  modelValue: string[];
  validationMode: "ranking_item" | "opinion";
  existingOpinions: readonly string[];
  disabled: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string[]] }>();
const { t } = useComponentI18n(seedOpinionsTranslations);
const { getFailureMessage } = useSeedOpinionValidationMessages();
let nextItemId = 0;
const items = ref(props.modelValue.map(createItem));
const atMappingLimit = computed(
  () =>
    props.validationMode === "opinion" &&
    items.value.length >= MAX_SEED_OPINIONS_PER_SUBMISSION
);
const errors = ref<Record<string, string | undefined>>({});
const activeId = ref<string>();
type FocusableOpinion = ComponentPublicInstance & { focus: () => void };
const itemRefs = new Map<string, FocusableOpinion>();

function createItem(content: string) {
  const id = String(nextItemId++);
  return { id, content };
}

watch(
  () => props.modelValue,
  (contents) => {
    if (
      contents.length === items.value.length &&
      contents.every(
        (content, index) => content === items.value[index]?.content
      )
    )
      return;
    items.value = contents.map((content, index) => {
      const existing = items.value[index];
      return existing?.content === content ? existing : createItem(content);
    });
    errors.value = {};
  },
  { deep: true }
);

function syncItems(): void {
  emit(
    "update:modelValue",
    items.value.map((item) => item.content)
  );
}

function updateItem({ id, content }: { id: string; content: string }): void {
  const item = items.value.find((item) => item.id === id);
  if (props.disabled || item === undefined) return;
  item.content = content;
  errors.value = {};
  syncItems();
}

function isFocusableOpinion(
  el: Element | ComponentPublicInstance
): el is FocusableOpinion {
  return "focus" in el && typeof el.focus === "function" && "$el" in el;
}

function setItemRef({
  el,
  id,
}: {
  el: Element | ComponentPublicInstance | null;
  id: string;
}): void {
  if (el !== null && isFocusableOpinion(el)) itemRefs.set(id, el);
  else itemRefs.delete(id);
}

async function focusItem(id: string): Promise<void> {
  await nextTick();
  const item = itemRefs.get(id);
  const element: unknown = item?.$el;
  if (element instanceof HTMLElement)
    element.scrollIntoView({ behavior: "smooth", block: "center" });
  item?.focus();
}

async function addItem(): Promise<void> {
  if (props.disabled || atMappingLimit.value) return;
  const item = createItem("");
  items.value.push(item);
  syncItems();
  await focusItem(item.id);
}

function removeItem(id: string): void {
  if (props.disabled) return;
  items.value = items.value.filter((item) => item.id !== id);
  itemRefs.delete(id);
  errors.value = {};
  syncItems();
}

function showFailure(failure: SeedOpinionValidationFailure): void {
  const item = items.value[failure.index];
  if (item === undefined) return;
  errors.value[item.id] = getFailureMessage(failure);
  void focusItem(item.id);
}

function validate(): boolean {
  errors.value = {};
  const failures = validateSeedOpinionAdditions({
    mode: props.validationMode,
    opinions: items.value.map((item) => item.content),
    existingOpinions: props.existingOpinions,
  });
  for (const failure of failures) {
    const item = items.value[failure.index];
    if (item !== undefined) errors.value[item.id] = getFailureMessage(failure);
  }
  const firstFailure = failures.at(0);
  if (firstFailure !== undefined) {
    const item = items.value[firstFailure.index];
    if (item !== undefined) void focusItem(item.id);
  }
  return failures.length === 0;
}

defineExpose({ validate, showFailure });
</script>

<style scoped lang="scss">
.seed-editor,
.seed-item {
  display: flex;
  flex-direction: column;
  gap: 2rem;
}
.shortcut-hint {
  margin: 0;
  color: $color-text-weak;
  font-size: 0.85rem;
}
.add-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  color: $color-text-weak;
}
.add-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
}
.statement-count {
  margin-inline-start: auto;
}
</style>
