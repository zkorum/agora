<template>
  <ClosedVoteWithdrawal
    v-if="
      conversationData?.metadata.isClosed === true &&
      (conversationData.metadata.conversationType === 'polis' ||
        (conversationData.metadata.conversationType === 'prioritizing' &&
          conversationData.metadata.prioritizationType === 'comparisons' &&
          conversationData.metadata.comparisonMethod === 'bws')) &&
      conversationData.metadata.isFinalizing !== true
    "
    :key="conversationData.metadata.conversationSlugId"
    :conversation-slug-id="conversationData.metadata.conversationSlugId"
    :method="
      conversationData.metadata.conversationType === 'polis'
        ? 'polis'
        : conversationData.metadata.prioritizationType
    "
  />
  <ComparisonVotingTab
    v-if="
      conversationData !== undefined &&
      conversationData.metadata.conversationType === 'prioritizing' &&
      conversationData.metadata.prioritizationType === 'comparisons' &&
      conversationData.metadata.comparisonMethod === 'bws'
    "
    :key="conversationData.metadata.comparisonMethod"
    :conversation-data="conversationData"
    :on-view-analysis="onViewAnalysis"
  />
  <ConversationCommentTab
    v-else-if="conversationData?.metadata.conversationType === 'polis'"
    :conversation-data="conversationData"
    :opinion-state="opinionState"
    :on-view-analysis="onViewAnalysis"
    :conversation-route-context="conversationRouteContext"
    :editing-opinion="editingOpinion"
    @edit-opinion="emit('editOpinion', $event)"
  />
</template>

<script setup lang="ts">
import ClosedVoteWithdrawal from "src/components/post/ClosedVoteWithdrawal.vue";
import ComparisonVotingTab from "src/components/post/comparison/ComparisonVotingTab.vue";
import ConversationCommentTab from "src/components/post/ConversationCommentTab.vue";
import type { OpinionEditRequest } from "src/composables/opinion/types";
import type { OpinionListState } from "src/composables/opinion/useOpinionListState";
import type {
  DisplayedOpinionItem,
  ExtendedConversationDisplayData,
} from "src/shared/types/zod";
import type { ConversationRouteContext } from "src/utils/router/conversationRouteContext";

const {
  conversationData,
  opinionState,
  onViewAnalysis,
  conversationRouteContext,
  editingOpinion,
} = defineProps<{
  // Dynamic route props can briefly clear during navigation teardown.
  conversationData: ExtendedConversationDisplayData | undefined;
  opinionState: OpinionListState;
  onViewAnalysis: () => void;
  conversationRouteContext: ConversationRouteContext;
  editingOpinion: DisplayedOpinionItem | undefined;
}>();

const emit = defineEmits<{
  editOpinion: [request: OpinionEditRequest];
}>();
</script>
