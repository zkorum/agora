<template>
  <SpaLink
    :to="{
      name: '/conversation/[postSlugId]/',
      params: { postSlugId: conversationSlugId },
      query: {
        opinion: opinionSlugId,
        filter: 'my_statements' satisfies CommentFilterOptions,
      },
    }"
  >
    <ZKHoverEffect
      :enable-hover="true"
      background-color="white"
      hover-variant="medium"
    >
      <div class="commentItemStyle">
        <div class="topRowFlex">
          <div class="postTitle">
            <ConversationTitle
              :is-private="!isIndexed"
              :title="conversationTitle"
              size="medium"
              :conversation-type-config="{
                conversationType: 'polis',
                votingPresentation: 'list',
              }"
              :external-source-config="null"
              :project-context="undefined"
              project-context-title-mode="original"
            />
          </div>
          <div @click.stop.prevent>
            <CommentActionOptions
              :comment-item="opinionItem"
              :post-slug-id="conversationSlugId"
              :conversation-route-context="normalConversationRouteContext"
              :editable-opinion="undefined"
              :editing-opinion-slug-id="undefined"
            />
          </div>
        </div>

        <UserIdentityCard
          :author-verified="false"
          :created-at="opinionItem.createdAt"
          :is-edited="opinionItem.isEdited ?? false"
          :user-identity="opinionItem.username"
          :show-verified-text="false"
          organization-image-url=""
          :show-avatar-fallback="true"
        />

        <div>
          <ZKHtmlContent
            :html-body="opinionItem.opinion"
            :compact-mode="false"
            :enable-links="false"
            :collapsible="false"
          />
        </div>

        <CommentModeration
          v-if="opinionItem.moderation?.status == 'moderated'"
          :moderation="opinionItem.moderation"
          :opinion-slug-id="opinionItem.opinionSlugId"
          :post-slug-id="conversationSlugId"
          :conversation-author-username="conversationAuthorUsername"
          :conversation-organization-name="conversationOrganizationName"
        />
      </div>
    </ZKHoverEffect>
  </SpaLink>
</template>

<script setup lang="ts">
import ConversationTitle from "src/components/features/conversation/ConversationTitle.vue";
import UserIdentityCard from "src/components/features/user/UserIdentityCard.vue";
import type { OpinionItem } from "src/shared/types/zod";
import type { CommentFilterOptions } from "src/utils/component/opinion";
import { normalConversationRouteContext } from "src/utils/router/conversationRouteContext";

import SpaLink from "../../ui-library/SpaLink.vue";
import ZKHoverEffect from "../../ui-library/ZKHoverEffect.vue";
import ZKHtmlContent from "../../ui-library/ZKHtmlContent.vue";
import CommentActionOptions from "../comments/group/item/CommentActionOptions.vue";
import CommentModeration from "../comments/group/item/CommentModeration.vue";

defineProps<{
  conversationSlugId: string;
  conversationTitle: string;
  isIndexed: boolean;
  opinionSlugId: string;
  opinionItem: OpinionItem;
  conversationAuthorUsername: string;
  conversationOrganizationName: string;
}>();
</script>

<style scoped lang="scss">
.postTitle {
  width: 100%;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
  font-size: 1.2rem;
  font-weight: var(--font-weight-medium);
}

.commentItemStyle {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: $container-padding;
}

.topRowFlex {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>
