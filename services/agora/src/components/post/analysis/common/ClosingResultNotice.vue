<template>
  <div
    v-if="props.status === 'pending' || props.status === 'failed'"
    role="status"
    class="text-caption"
  >
    {{ t(props.status) }}
  </div>
</template>

<script setup lang="ts">
import { useComponentI18n } from "src/composables/ui/useComponentI18n";

import {
  type ClosingResultNoticeTranslations,
  closingResultNoticeTranslations,
} from "./ClosingResultNotice.i18n";

const props = defineProps<{
  status: "ready" | "pending" | "failed" | undefined;
}>();
const { t } = useComponentI18n<ClosingResultNoticeTranslations>(
  closingResultNoticeTranslations
);
</script>
