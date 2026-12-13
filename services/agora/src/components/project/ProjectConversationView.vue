<template>
  <div
    class="project-conversation-view"
    :class="{ 'project-conversation-view--report-layout': reportLayout }"
    :dir="projectTextDirection"
  >
    <main>
      <section
        class="project-conversation-view__banner"
        :style="{
          '--project-gradient-start':
            projectBrandPalettes[project.bannerVariant].start,
          '--project-gradient-end':
            projectBrandPalettes[project.bannerVariant].end,
        }"
        :class="{
          'project-conversation-view__banner--with-image':
            effectiveBannerImageUrl !== undefined,
        }"
      >
        <ProjectBannerImage
          v-if="effectiveBannerImageUrl !== undefined"
          class="project-conversation-view__banner-image"
          :src="effectiveBannerImageUrl"
          :alt="t('bannerImageAlt', { title: projectTitle })"
        />
        <div v-else class="project-conversation-view__banner-grid"></div>
        <div class="project-conversation-view__banner-controls">
          <ProjectLanguageSelect
            v-if="hasMultipleLanguageOptions"
            v-model:selected-language="selectedLanguage"
            :language-options="languageOptions"
            :conversation-supported-language-codes="
              conversationSupportedLanguageCodes
            "
            :text-direction="projectTextDirection"
          />

          <div
            class="project-conversation-view__consultation-pill"
            :class="{
              'project-conversation-view__consultation-pill--closed':
                conversationData.metadata.isClosed,
            }"
          >
            <ZKLiveStatusDot
              class="project-conversation-view__consultation-dot"
              :active="!conversationData.metadata.isClosed"
              tone="positive"
            />
            {{
              conversationData.metadata.isClosed
                ? t("closedConsultation")
                : t("liveConsultation")
            }}
          </div>
        </div>
      </section>

      <div class="project-conversation-view__shell">
        <div class="project-conversation-view__content-grid">
          <div class="project-conversation-view__conversation">
            <ProjectConversationHeaderCard
              :project="project"
              :project-title="projectTitle"
              :conversation-data="conversationData"
              :initial-display-content="initialDisplayContent"
              :selected-language="selectedLanguage"
              @conversation-deleted="emit('conversationDeleted')"
            />

            <section class="project-conversation-view__conversation-stream">
              <slot name="conversation-actions" />

              <div class="project-conversation-view__toolbar">
                <slot name="conversation-toolbar" />
              </div>

              <div class="project-conversation-view__feed">
                <slot name="conversation-feed" />
              </div>
            </section>
          </div>

          <div
            class="project-conversation-view__aside"
            :class="{
              'project-conversation-view__aside--with-documents':
                project.documents.length > 0,
            }"
          >
            <ProjectDetailsAside
              class="project-conversation-view__details"
              :attributions="project.attributions"
              :contact="project.contact"
              :language-code="selectedLanguage"
            />
            <ProjectDocuments
              :project-slug="project.slug"
              :documents="project.documents"
              :language-code="selectedLanguage"
              :access-document="accessDocument"
            />
          </div>

          <ProjectPageFooter
            class="project-conversation-view__footer"
            :language-code="selectedLanguage"
          />
        </div>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia";
import ZKLiveStatusDot from "src/components/ui-library/ZKLiveStatusDot.vue";
import { projectBrandPalettes } from "src/shared/branding/emailBranding";
import {
  getLanguageTextDirection,
  type SupportedDisplayLanguageCodes,
} from "src/shared/languages";
import type { ConversationContentFetchResponse } from "src/shared/types/dto";
import type { ExtendedConversationDisplayData } from "src/shared/types/zod";
import { useLanguageStore } from "src/stores/language";
import { useProjectContentQuery } from "src/utils/api/contentTranslation/useContentTranslationQueries";
import { getConversationLanguageSettingSourceLanguageCode } from "src/utils/translation/contentTranslation";
import type { ContentTranslationSubscription } from "src/utils/translation/contentTranslationSubscriptions";
import {
  getContentTranslationEventIdentity,
  isContentTranslationEventForIdentity,
  useContentTranslationRecovery,
} from "src/utils/translation/useContentTranslationRecovery";
import { computed } from "vue";

import ProjectBannerImage from "./ProjectBannerImage.vue";
import ProjectConversationHeaderCard from "./ProjectConversationHeaderCard.vue";
import ProjectDetailsAside from "./ProjectDetailsAside.vue";
import ProjectDocuments from "./ProjectDocuments.vue";
import {
  getConversationSourceDisplayLanguageCode,
  getConversationSupportedLanguageCodes,
  shouldTranslateProjectForConversation,
} from "./projectLanguageOptions";
import ProjectLanguageSelect from "./ProjectLanguageSelect.vue";
import ProjectPageFooter from "./ProjectPageFooter.vue";
import {
  type ProjectPageTranslations,
  translateProjectPageText,
} from "./projectPageI18n";
import type {
  ProjectDocumentAccess,
  ProjectLanguageOption,
  ProjectPageData,
} from "./projectPageTypes";

const props = defineProps<{
  project: ProjectPageData;
  conversationData: ExtendedConversationDisplayData;
  initialDisplayContent?: ConversationContentFetchResponse;
  languageOptions: readonly ProjectLanguageOption[];
  accessDocument: ProjectDocumentAccess;
  takeProjectTranslationRequest: () => boolean;
  bannerImageUrl?: string;
  reportLayout?: boolean;
}>();
const emit = defineEmits<{
  conversationDeleted: [];
}>();

const { displayLanguage } = storeToRefs(useLanguageStore());

const selectedLanguage = defineModel<SupportedDisplayLanguageCodes>(
  "selectedLanguage",
  { required: true }
);

const projectTextDirection = computed(() =>
  getLanguageTextDirection(selectedLanguage.value)
);
const effectiveBannerImageUrl = computed(
  () => props.bannerImageUrl ?? props.project.bannerImageUrl
);
const hasMultipleLanguageOptions = computed(
  () => new Set(props.languageOptions.map((option) => option.value)).size > 1
);
const conversationSupportedLanguageCodes = computed(() => {
  const metadata = props.conversationData.metadata;
  return getConversationSupportedLanguageCodes({
    sourceLanguageCode: getConversationSourceDisplayLanguageCode({
      detectedDisplayLanguageCode:
        metadata.contentLanguageMetadata.detectedDisplayLanguageCode,
      sourceLanguageCode: getConversationLanguageSettingSourceLanguageCode({
        contentLanguageMetadata: metadata.contentLanguageMetadata,
        languageSetting: metadata.languageSetting,
      }),
    }),
    configuredLanguageCodes:
      metadata.multilingualSetting.additionalLanguageCodes,
    dynamicTranslationEnabled:
      metadata.multilingualSetting.dynamicTranslationEnabled,
  });
});
const translateProjectToSelectedLanguage = computed(() =>
  shouldTranslateProjectForConversation({
    selectedLanguageCode: selectedLanguage.value,
    languageOptions: props.languageOptions,
    conversationSupportedLanguageCodes:
      conversationSupportedLanguageCodes.value,
    dynamicTranslationEnabled:
      props.conversationData.metadata.multilingualSetting
        .dynamicTranslationEnabled,
    projectDynamicTranslationEnabled: props.project.dynamicTranslationEnabled,
  })
);
const projectTranslationIdentity = computed(() =>
  getContentTranslationEventIdentity({
    subject: {
      kind: "project",
      projectSlug: props.project.slug,
      sourceVersion: props.project.displayContent.sourceVersion,
    },
    targetLanguageCode: displayLanguage.value,
  })
);
const translatedProjectContentQuery = useProjectContentQuery({
  projectSlug: computed(() => props.project.slug),
  conversationSlugId: computed(
    () => props.conversationData.metadata.conversationSlugId
  ),
  sourceVersion: computed(() => props.project.displayContent.sourceVersion),
  mode: "translated",
  requestMode: () =>
    props.takeProjectTranslationRequest()
      ? "queue_if_missing"
      : "read_existing",
  enabled: translateProjectToSelectedLanguage,
});
useContentTranslationRecovery({
  subscription: computed<ContentTranslationSubscription>(() => ({
    kind: "project",
    projectSlug: props.project.slug,
    targetLanguageCode: displayLanguage.value,
  })),
  canRefresh: computed(() => !translatedProjectContentQuery.isFetching.value),
  identity: projectTranslationIdentity,
  enabled: translateProjectToSelectedLanguage,
  isPending: computed(() => {
    const status = translatedProjectContentQuery.data.value?.status;
    return (
      translatedProjectContentQuery.isPending.value ||
      translatedProjectContentQuery.isError.value ||
      status === "pending" ||
      status === "running"
    );
  }),
  classifyEvent: (data) => {
    if (
      !isContentTranslationEventForIdentity({
        data,
        subject: {
          kind: "project",
          projectSlug: props.project.slug,
          sourceVersion: props.project.displayContent.sourceVersion,
        },
        targetLanguageCode: displayLanguage.value,
      })
    ) {
      return "ignore";
    }
    return data.status === "failed" ? "fail" : "refresh";
  },
  refresh: async () => {
    const result = await translatedProjectContentQuery.refetch();
    if (result.isError || result.data === undefined) {
      return "pending";
    }
    if (result.data.status === "failed") {
      return "failed";
    }
    return result.data.status === "available" ? "settled" : "pending";
  },
  onFailure: () => undefined,
});
const projectTitle = computed(() => {
  const translatedContent = translatedProjectContentQuery.data.value;
  const displayContent =
    translateProjectToSelectedLanguage.value &&
    translatedContent?.status === "available"
      ? translatedContent
      : props.project.displayContent;
  return displayContent.status === "available"
    ? displayContent.content.title
    : "";
});
function t(
  key: keyof ProjectPageTranslations,
  params?: Readonly<Record<string, string | number>>
): string {
  return translateProjectPageText({
    languageCode: selectedLanguage.value,
    key,
    params,
  });
}
</script>

<style scoped lang="scss">
.project-conversation-view {
  box-sizing: border-box;
  min-height: 100dvh;
  overflow-x: clip;
  background:
    radial-gradient(
      circle at 1px 1px,
      rgba($ink-darkest, 0.035) 1px,
      transparent 0
    ),
    $app-background-color;
  background-size: 24px 24px;
  color: $ink-darker;
}

.project-conversation-view *,
.project-conversation-view *::before,
.project-conversation-view *::after {
  box-sizing: inherit;
}

main {
  padding-bottom: 3rem;
}

.project-conversation-view__banner {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  height: clamp(12.5rem, 25vw, 17rem);
  overflow: hidden;
  background: linear-gradient(
    135deg,
    var(--project-gradient-start),
    var(--project-gradient-end)
  );
}

.project-conversation-view__banner-image {
  grid-area: 1 / 1;
  align-self: start;
}

.project-conversation-view__banner::after {
  content: "";
  position: absolute;
  z-index: 1;
  inset-inline: 0;
  bottom: -0.05rem;
  height: 2.35rem;
  background: linear-gradient(
    180deg,
    rgba($app-background-color, 0),
    rgba($app-background-color, 0.42) 62%,
    $app-background-color
  );
  backdrop-filter: blur(3px) saturate(1.02);
  -webkit-backdrop-filter: blur(3px) saturate(1.02);
  pointer-events: none;
}

.project-conversation-view__banner-grid {
  position: absolute;
  z-index: 1;
  inset: 0;
  background:
    radial-gradient(circle at 20% 20%, rgba(white, 0.22), transparent 26%),
    radial-gradient(circle at 72% 26%, rgba(white, 0.2), transparent 22%),
    linear-gradient(
      180deg,
      rgba($ink-darkest, 0.08),
      rgba($app-background-color, 0.88)
    );
}

.project-conversation-view__banner.project-conversation-view__banner--with-image {
  height: auto;
  background: $app-background-color;

  &::after {
    display: none;
  }
}

.project-conversation-view__banner--with-image
  + .project-conversation-view__shell {
  .project-conversation-header-card {
    margin-block-start: 0;
  }
}

.project-conversation-view__banner-controls {
  // Share the image's grid cell so short artwork still makes room for controls.
  grid-area: 1 / 1;
  align-self: start;
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1rem;
  width: min(72rem, calc(100% - 2rem));
  margin: 0 auto;
  padding-block: 0.85rem;
}

.project-conversation-view__consultation-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.7rem;
  margin-inline-start: auto;
  padding: 0.48rem 0.75rem;
  border-radius: 999px;
  background: rgba($ink-base, 0.78);
  color: white;
  font-size: 0.78rem;
  font-weight: var(--font-weight-bold);
  line-height: 1;
  box-shadow: 0 0.25rem 1rem rgba(10, 7, 20, 0.14);
}

.project-conversation-view__consultation-dot {
  flex: none;
  width: 0.6rem;
  height: 0.6rem;
}

.project-conversation-view__consultation-pill--closed {
  .project-conversation-view__consultation-dot {
    background: $sky-dark;
  }
}

.project-conversation-view__shell {
  position: relative;
  width: min(72rem, calc(100% - 2rem));
  margin: 0 auto;
}

.project-conversation-view__content-grid {
  display: grid;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) minmax(18rem, 22rem);
  grid-template-areas:
    "conversation aside"
    "footer aside";
  column-gap: clamp(1.4rem, 4vw, 2.7rem);
  row-gap: 1rem;
  align-items: start;
}

.project-conversation-view__conversation,
.project-conversation-view__aside {
  min-width: 0;
}

.project-conversation-view__conversation {
  // Keep header/feed spacing independent of the sidebar's intrinsic height.
  grid-area: conversation;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas:
    "title"
    "stream";
  gap: 1rem;
}

.project-conversation-view__conversation-stream {
  grid-area: stream;
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.5rem;
}

.project-conversation-view__toolbar {
  display: flex;
  justify-content: flex-end;
}

.project-conversation-view__feed {
  min-width: 0;
}

.project-conversation-view__footer {
  grid-area: footer;
  padding-block: 2.5rem 5.5rem;
}

.project-conversation-view__aside {
  grid-area: aside;
  display: flex;
  flex-direction: column;
  gap: 2.35rem;
  position: sticky;
  top: 0;
}

// Document lists can make the sidebar taller than the viewport.
.project-conversation-view__aside--with-documents {
  position: static;
}

@media (min-width: 861px) {
  .project-conversation-view__aside {
    padding-block-start: 1.5rem;
  }
}

@media (max-width: 860px) {
  .project-conversation-view__shell {
    width: min(35.9375rem, 100%);
  }

  .project-conversation-view__content-grid {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      "conversation"
      "aside"
      "footer";
    padding-inline: 1rem;
  }

  .project-conversation-view__aside {
    position: static;
  }

  .project-conversation-view__details,
  .project-conversation-view__aside:not(
    .project-conversation-view__aside--with-documents
  ) {
    display: none;
  }
}

@media (max-width: 1180px) {
  .project-conversation-view--report-layout {
    .project-conversation-view__content-grid {
      grid-template-columns: 1fr;
      grid-template-areas:
        "conversation"
        "aside"
        "footer";
    }

    .project-conversation-view__aside {
      position: static;
    }

    .project-conversation-view__details,
    .project-conversation-view__aside:not(
      .project-conversation-view__aside--with-documents
    ) {
      display: none;
    }
  }
}

@media (max-width: 520px) {
  .project-conversation-view__banner-controls {
    width: calc(100% - 1.2rem);
    padding-block: 0.7rem;
  }

  .project-conversation-view__consultation-pill {
    padding: 0.5rem 0.7rem;
    font-size: 0.78rem;
  }
}
</style>
