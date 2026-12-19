<template>
  <NewConversationLayout v-slot="{ isActive }">
    <Teleport v-if="isActive && !isNavigatingAway" to="#page-header">
      <DefaultMenuBar :click-to-scroll-top="false">
        <template #left>
          <BackButton
            :fallback-route="{ name: '/conversation/new/create/' }"
            @click="handleBack"
          />
        </template>
        <template #right>
          <PrimeButton
            :label="t('nextButton')"
            class="next-button"
            @click="onSubmit()"
          />
        </template>
      </DefaultMenuBar>
    </Teleport>

    <div class="container">
      <!-- Title with Privacy Label -->
      <ConversationTitle
        :is-private="conversationDraft.isPrivate"
        :title="conversationDraft.title"
        size="large"
        :conversation-type-config="conversationDraft"
        :external-source-config="conversationDraft.externalSourceConfig"
        :project-context="undefined"
        project-context-title-mode="original"
      />

      <ParticipantStatementsSetting
        v-model="participantStatements"
        :disabled="isNavigatingAway"
      />

      <!-- GitHub-linked: show read-only preview (items will sync from GitHub) -->
      <div
        v-if="conversationDraft.externalSourceConfig !== null"
        class="seed-opinions-section"
      >
        <div class="section-title">{{ t("githubSyncTitle") }}</div>
        <p class="section-description">
          {{ t("githubSyncDescription") }}
        </p>
        <div v-if="isLoadingPreview" class="preview-loading">
          <q-spinner size="1.5rem" />
          <span>{{ t("loadingGithubPreview") }}</span>
        </div>
        <ErrorRetryBlock
          v-else-if="previewError"
          compact
          :title="t('githubPreviewError')"
          :retry-label="t('githubPreviewRetry')"
          @retry="retryPreview"
        />
        <div v-else-if="githubPreviewItems.length > 0" class="opinions-list">
          <div
            v-for="item in githubPreviewItems"
            :key="item.number"
            class="github-preview-item"
          >
            <span class="preview-item-title">{{ item.title }}</span>
            <a
              :href="item.htmlUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="preview-item-link"
              @click.stop
            >
              <q-icon name="mdi-open-in-new" size="0.875rem" />
            </a>
          </div>
        </div>
        <div v-else class="preview-empty">
          {{ t("noGithubIssuesFound") }}
        </div>
      </div>

      <!-- Manual: Add Seed Opinions Section -->
      <div v-else class="seed-opinions-section">
        <div class="section-title">
          {{
            isPrioritizingDraft
              ? t("addPrioritizationItems")
              : t("addSeedOpinions")
          }}
        </div>
        <p class="section-description">
          {{
            isPrioritizingDraft
              ? t("prioritizationSeedDescription")
              : t("seedOpinionsDescription")
          }}
        </p>
        <SeedOpinionEditor
          ref="seedEditor"
          v-model="conversationDraft.seedOpinions"
          :suggestion-context="conversationDraft"
          :existing-opinions="[]"
          :disabled="isNavigatingAway"
          :edit-conversation-route="{ name: '/conversation/new/create/' }"
          @login-required="showLoginDialog = true"
          @edit-conversation="handleBack"
        />
      </div>
    </div>

    <NewConversationRouteGuard
      :allowed-routes="[
        '/conversation/new/create/',
        '/conversation/new/survey/',
        '/welcome/',
      ]"
      :has-unsaved-changes="isDraftModified"
      :reset-draft="resetDraft"
    />

    <PreParticipationIntentionDialog
      v-model="showLoginDialog"
      :ok-callback="() => {}"
      active-intention="newConversation"
    />
  </NewConversationLayout>
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia";
import Button from "primevue/button";
import PreParticipationIntentionDialog from "src/components/authentication/intention/PreParticipationIntentionDialog.vue";
import ConversationTitle from "src/components/features/conversation/ConversationTitle.vue";
import BackButton from "src/components/navigation/buttons/BackButton.vue";
import DefaultMenuBar from "src/components/navigation/header/DefaultMenuBar.vue";
import NewConversationLayout from "src/components/newConversation/NewConversationLayout.vue";
import NewConversationRouteGuard from "src/components/newConversation/NewConversationRouteGuard.vue";
import ParticipantStatementsSetting from "src/components/newConversation/ParticipantStatementsSetting.vue";
import SeedOpinionEditor from "src/components/newConversation/SeedOpinionEditor.vue";
import {
  type SeedOpinionsTranslations,
  seedOpinionsTranslations,
} from "src/components/newConversation/SeedOpinions.i18n";
import ErrorRetryBlock from "src/components/ui/ErrorRetryBlock.vue";
import { useConversationDraft } from "src/composables/conversation/draft";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { participationIssue } from "src/shared/participationRequirements";
import { useAuthenticationStore } from "src/stores/authentication";
import { useNewPostDraftsStore } from "src/stores/newConversationDrafts";
import { useComparisonApi } from "src/utils/api/comparison/comparison";
import {
  isHistoryBackToPath,
  navigateBackOrReplace,
} from "src/utils/nav/historyBack";
import { useNotify } from "src/utils/ui/notify";
import { computed, nextTick, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

defineOptions({
  components: {
    PrimeButton: Button,
  },
});

const { isLoggedIn } = storeToRefs(useAuthenticationStore());
const router = useRouter();
const { showNotifyMessage } = useNotify();

// Use composable for validation and draft management (with syncToStore: true since we're in create flow)
const {
  validateForReview,
  isDraftModified,
  resetDraft,
  participantStatements,
} = useConversationDraft({ syncToStore: true });
const { conversationDraft } = storeToRefs(useNewPostDraftsStore());
const isPrioritizingDraft = computed(
  () =>
    conversationDraft.value.conversationType === "prioritizing" &&
    conversationDraft.value.prioritizationType === "comparisons"
);

const { previewGitHubIssues } = useComparisonApi();
const showLoginDialog = ref(false);
const isNavigatingAway = ref(false);

const seedEditor = ref<InstanceType<typeof SeedOpinionEditor>>();

async function handleBack(event: MouseEvent): Promise<void> {
  event.preventDefault();
  if (isNavigatingAway.value) return;
  isNavigatingAway.value = true;

  const fallbackRoute = { name: "/conversation/new/create/" } as const;
  await navigateBackOrReplace({
    router,
    fallbackRoute,
    shouldNavigateBack: isHistoryBackToPath({
      historyBack: window.history.state?.back,
      expectedPath: "/conversation/new/create/",
    }),
  });
}

// GitHub preview state
interface GitHubPreviewItem {
  number: number;
  title: string;
  htmlUrl: string;
}
const isLoadingPreview = ref(false);
const previewError = ref(false);
const githubPreviewItems = ref<GitHubPreviewItem[]>([]);

const { t } = useComponentI18n<SeedOpinionsTranslations>(
  seedOpinionsTranslations
);

onMounted(async () => {
  await nextTick();

  const validation = validateForReview();

  if (!validation.isValid) {
    isNavigatingAway.value = true;
    await router.replace({ name: "/conversation/new/create/" });
    return;
  }

  // Fetch GitHub preview if this is a GitHub-linked conversation
  if (conversationDraft.value.externalSourceConfig !== null) {
    await fetchGitHubPreview();
  }
});

async function fetchGitHubPreview(): Promise<void> {
  const config = conversationDraft.value.externalSourceConfig;
  if (config === null) return;

  isLoadingPreview.value = true;
  previewError.value = false;
  githubPreviewItems.value = [];

  const response = await previewGitHubIssues({
    repository: config.repository,
    label: config.label,
  });

  if (response.status === "success") {
    githubPreviewItems.value = response.data.issues.map((issue) => ({
      number: issue.number,
      title: issue.title,
      htmlUrl: issue.htmlUrl,
    }));
  } else {
    previewError.value = true;
  }

  isLoadingPreview.value = false;
}

async function retryPreview(): Promise<void> {
  await fetchGitHubPreview();
}

function validateSeedOpinions(): boolean {
  // GitHub-linked conversations don't need manual seeds
  if (conversationDraft.value.externalSourceConfig !== null) {
    return true;
  }

  if (seedEditor.value?.validate() !== true) return false;
  const issue = participationIssue({
    method: isPrioritizingDraft.value ? "comparisons" : "polis",
    count: conversationDraft.value.seedOpinions.length,
    // Vue's manual ranking flow always starts with a pair to compare.
    allowSubmissions:
      !isPrioritizingDraft.value &&
      participantStatements.value.supported &&
      participantStatements.value.enabled,
  });
  if (issue) {
    showNotifyMessage(
      issue === "comparison"
        ? t("needMinimumForPrioritization")
        : t("addOpinion")
    );
    return false;
  }

  return true;
}

async function onSubmit() {
  if (isNavigatingAway.value) return;

  if (!isLoggedIn.value) {
    showLoginDialog.value = true;
    return;
  }

  if (!validateSeedOpinions()) {
    return;
  }

  isNavigatingAway.value = true;
  await router.push({ name: "/conversation/new/survey/" });
}
</script>

<style scoped lang="scss">
.container {
  padding-top: 0.5rem;
  padding-bottom: 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 2rem;
}

.next-button:focus-visible {
  outline: 3px solid rgba(107, 78, 255, 0.4);
  outline-offset: 3px;
}

.seed-opinions-section {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.section-title {
  font-size: 1.1rem;
  font-weight: var(--font-weight-medium);
  margin: 0;
  color: #333;
}

.section-description {
  color: #666;
  font-size: 0.9rem;
  line-height: 1.4;
  margin: 0;
}

.opinions-list {
  display: flex;
  flex-direction: column;
  gap: 2rem;
}

.preview-loading {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  color: $color-text-weak;
  padding: 1rem 0;
}

.github-preview-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  background: $app-background-color;
  border-radius: 8px;
}

.preview-item-title {
  flex: 1;
  min-width: 0;
  font-size: 0.95rem;
  color: #333;
}

.preview-item-link {
  color: $color-text-weak;
  flex-shrink: 0;

  &:hover {
    color: $primary;
  }
}

.preview-empty {
  color: $color-text-weak;
  font-size: 0.9rem;
  padding: 1rem 0;
}
</style>
