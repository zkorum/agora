<template>
  <ZKInfoBanner
    :message="cooldownMessage"
    :link="{
      label: viewLast,
      to: {
        name: '/conversation/[conversationSlugId]/export.[exportId]',
        params: { conversationSlugId, exportId: lastExportSlugId },
      },
    }"
  />
</template>

<script setup lang="ts">
import { useNow } from "@vueuse/core";
import ZKInfoBanner from "src/components/ui-library/ZKInfoBanner.vue";
import { computed } from "vue";

import { useExportCooldownText } from "./useExportCooldownText";

interface Props {
  cooldownEndsAt: Date;
  lastExportSlugId: string;
  conversationSlugId: string;
}

const props = defineProps<Props>();

const { formatWait, viewLast } = useExportCooldownText();

const now = useNow({ interval: 1000 });

const cooldownMessage = computed(() =>
  formatWait(props.cooldownEndsAt.getTime() - now.value.getTime())
);
</script>
