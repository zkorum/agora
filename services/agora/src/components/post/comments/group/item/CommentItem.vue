<template>
  <div>
    <div class="container">
      <div class="topBar">
        <!-- TODO: Pass author verified flag here -->
        <OpinionIdentityCard
          :author-verified="false"
          :created-at="commentItem.createdAt"
          :user-identity="commentItem.username"
          :show-verified-text="false"
          organization-image-url=""
          :is-seed="commentItem.isSeed"
          :is-edited="commentItem.isEdited ?? false"
        />

        <CommentActionOptions
          v-if="
            props.conversationRouteContext.kind !== 'embed' &&
            editingOpinionSlugId !== commentItem.opinionSlugId
          "
          :comment-item="commentItem"
          :post-slug-id="postSlugId"
          :conversation-route-context="props.conversationRouteContext"
          :editable-opinion="commentItem"
          :editing-opinion-slug-id="editingOpinionSlugId"
          @edit-opinion="beginEditOpinion"
          @deleted="deletedComment()"
        />
      </div>

      <div ref="contentElement" class="comment-content">
        <ContentTranslationControl
          v-if="contentTranslation?.isAvailable === true"
          :model-value="contentTranslation.mode"
          :source-language-label="contentTranslation.sourceLanguageLabel"
          :translation-status="contentTranslation.translationStatus"
          class="translation-control"
          @update:model-value="emit('update:contentTranslationMode', $event)"
        />

        <ZKHtmlContent
          :html-body="displayedOpinion"
          :compact-mode="false"
          :enable-links="true"
        />
      </div>

      <div class="commentAdditionalDetailsFlex">
        <CommentModeration
          v-if="commentItem.moderation?.status == 'moderated'"
          :moderation="commentItem.moderation"
          :opinion-slug-id="commentItem.opinionSlugId"
          :post-slug-id="postSlugId"
          :conversation-author-username="conversationAuthorUsername"
          :conversation-organization-name="conversationOrganizationName"
        />

        <div class="comment-actions">
          <CommentActionBar
            :comment-item="commentItem"
            :source-version="commentItem.displayContent.sourceVersion"
            :post-slug-id="postSlugId"
            :voting-utilities="votingUtilities"
            :on-view-analysis="props.onViewAnalysis"
            :is-voting-disabled="
              props.isVotingDisabled ||
              editingOpinionSlugId === commentItem.opinionSlugId
            "
            :show-vote-results="props.showVoteResults"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import OpinionIdentityCard from "src/components/post/comments/OpinionIdentityCard.vue";
import ContentTranslationControl from "src/components/translation/ContentTranslationControl.vue";
import type {
  OpinionEditRequest,
  OpinionVotingUtilities,
} from "src/composables/opinion/types";
import type {
  DisplayedOpinionItem,
  LocalizedContentTranslationStatus,
} from "src/shared/types/zod";
import type { ConversationRouteContext } from "src/utils/router/conversationRouteContext";
import type { ContentTranslationDisplayMode } from "src/utils/translation/contentTranslation";
import { computed, useTemplateRef } from "vue";

import ZKHtmlContent from "../../../../ui-library/ZKHtmlContent.vue";
import CommentActionBar from "./CommentActionBar.vue";
import CommentActionOptions from "./CommentActionOptions.vue";
import CommentModeration from "./CommentModeration.vue";

interface CommentContentTranslationPreview {
  isAvailable: boolean;
  isLoadingInitialTranslation: boolean;
  mode: ContentTranslationDisplayMode;
  sourceLanguageLabel: string | undefined;
  translationStatus: LocalizedContentTranslationStatus;
  translatedOpinion: string;
}

const props = defineProps<{
  cardElement: HTMLElement | undefined;
  commentItem: DisplayedOpinionItem;
  editingOpinionSlugId: string | undefined;
  postSlugId: string;
  conversationAuthorUsername: string;
  conversationOrganizationName: string;
  votingUtilities: OpinionVotingUtilities;
  onViewAnalysis: () => void;
  isVotingDisabled: boolean;
  showVoteResults: boolean;
  contentTranslation: CommentContentTranslationPreview | undefined;
  conversationRouteContext: ConversationRouteContext;
}>();

const emit = defineEmits<{
  deleted: [opinionSlugId: string];
  editOpinion: [request: OpinionEditRequest];
  "update:contentTranslationMode": [mode: ContentTranslationDisplayMode];
}>();

const contentElement = useTemplateRef<HTMLElement>("contentElement");

function beginEditOpinion(opinion: DisplayedOpinionItem): void {
  const card = props.cardElement;
  const content = contentElement.value;
  if (card === undefined || content === null) return;
  emit("editOpinion", { opinion, sourceElements: { card, content } });
}

const displayedOpinion = computed(() => {
  if (
    props.contentTranslation?.mode === "translated" &&
    props.contentTranslation.translationStatus === "completed"
  ) {
    return props.contentTranslation.translatedOpinion;
  }
  return props.commentItem.opinion;
});

function deletedComment() {
  emit("deleted", props.commentItem.opinionSlugId);
}
</script>

<style scoped lang="scss">
.container {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin: $container-padding;
}

.topBar {
  display: flex;
  justify-content: space-between;
  flex-wrap: nowrap;
}

.commentAdditionalDetailsFlex {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
}

.comment-content {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.comment-content :deep(p) {
  margin-block: 0;
}

.comment-content :deep(p + p) {
  margin-top: 0.5rem;
}

.comment-actions {
  margin-top: 0.125rem;
}

.translation-control {
  margin-bottom: 0;
}
</style>
