<template>
  <div>
    <Teleport v-if="isActive" to="#page-header">
      <HomeMenuBar>
        <template #center>
          <div>{{ t("notifications") }}</div>
        </template>
      </HomeMenuBar>
    </Teleport>

    <PullToRefresh @refresh="pullDownTriggered">
      <div v-if="stickyNotificationList.length > 0" class="widthConstraint">
        <SpaLink
          v-for="securityNotification in stickyNotificationList"
          :key="securityNotification.slugId"
          :to="getRouteFromTarget(securityNotification.routeTarget)"
          class="securityNotification"
        >
          <div class="iconWrapper">
            <div class="unreadDot"></div>
            <ZKIcon
              name="mdi:shield-alert-outline"
              size="1.8rem"
              color="#8a5a00"
            />
          </div>
          <div class="notificationRightPortion">
            <div class="securityCategory">{{ tSecurity("category") }}</div>
            <div class="titleStyle unreadTitle">{{ tSecurity("title") }}</div>
            <div class="messageStyle">{{ tSecurity("description") }}</div>
            <div class="securityAction">{{ tSecurity("action") }}</div>
          </div>
        </SpaLink>
      </div>
      <PageLoadingSpinner v-if="isLoading" />

      <ErrorRetryBlock
        v-else-if="isError"
        :title="t('errorTitle')"
        :retry-label="t('retryButton')"
        @retry="loadInitialData()"
      />

      <q-infinite-scroll
        v-else-if="isAuthInitialized"
        :offset="2000"
        :disable="!hasMore"
        @load="onLoad"
      >
        <div class="widthConstraint">
          <div class="notificaitonListFlexStyle">
            <SpaLink
              v-for="notificationItem in notificationList"
              :key="notificationItem.slugId"
              :to="getRouteFromTarget(notificationItem.routeTarget)"
            >
              <ZKHoverEffect
                :enable-hover="true"
                background-color="white"
                hover-variant="medium"
              >
                <div
                  class="notificationItemBase"
                  :class="{ unreadNotification: !notificationItem.isRead }"
                >
                  <div class="iconWrapper">
                    <div
                      v-if="!notificationItem.isRead"
                      class="unreadDot"
                    ></div>
                    <ZKIcon
                      :name="getIconFromNotificationType(notificationItem.type)"
                      size="1.8rem"
                      color="black"
                    />
                  </div>

                  <div class="notificationRightPortion">
                    <div>
                      <UserAvatar
                        v-if="notificationItem.type === 'new_opinion'"
                        :user-identity="notificationItem.username"
                        :size="32"
                      />
                    </div>
                    <div
                      class="titleStyle"
                      :class="{ unreadTitle: !notificationItem.isRead }"
                    >
                      {{ getTitleFromNotification(notificationItem) }}
                    </div>

                    <div
                      v-if="notificationItem.displayMessage"
                      class="messageStyle"
                    >
                      <ZKHtmlContent
                        :html-body="notificationItem.displayMessage"
                        :compact-mode="false"
                        :enable-links="false"
                        :collapsible="false"
                      />
                    </div>
                  </div>
                </div>
              </ZKHoverEffect>
            </SpaLink>
          </div>
        </div>

        <div v-if="notificationList.length > 0" class="endOfFeed">
          {{ t("endOfFeed") }}
        </div>

        <div
          v-if="
            notificationList.length === 0 && stickyNotificationList.length === 0
          "
          class="endOfFeed"
        >
          {{ t("noNotifications") }}
        </div>
      </q-infinite-scroll>
    </PullToRefresh>
  </div>
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia";
import UserAvatar from "src/components/account/UserAvatar.vue";
import { HomeMenuBar } from "src/components/navigation/header/variants";
import ErrorRetryBlock from "src/components/ui/ErrorRetryBlock.vue";
import PageLoadingSpinner from "src/components/ui/PageLoadingSpinner.vue";
import PullToRefresh from "src/components/ui/PullToRefresh.vue";
import SpaLink from "src/components/ui-library/SpaLink.vue";
import ZKHoverEffect from "src/components/ui-library/ZKHoverEffect.vue";
import ZKHtmlContent from "src/components/ui-library/ZKHtmlContent.vue";
import ZKIcon from "src/components/ui-library/ZKIcon.vue";
import { usePageLayout } from "src/composables/layout/usePageLayout";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { isNetworkOffline } from "src/composables/useNetworkStatus";
import type {
  RegularNotificationItem,
  RouteTarget,
} from "src/shared/types/zod";
import { useAuthenticationStore } from "src/stores/authentication";
import { useNotificationStore } from "src/stores/notification";
import { handleNotificationRequestError } from "src/utils/api/notification/requestError";
import {
  type SecurityAddEmailTranslations,
  securityAddEmailTranslations,
} from "src/utils/notification/securityAddEmail.i18n";
import type { DisplayNotification } from "src/utils/notification/transform";
import {
  nextTick,
  onActivated,
  onDeactivated,
  onScopeDispose,
  ref,
  watch,
} from "vue";
import type { RouteLocationRaw } from "vue-router";

import {
  type NotificationTranslations,
  notificationTranslations,
} from "./index.i18n";

defineOptions({ name: "NotificationPage" });

const { isActive } = usePageLayout({});

const notificationStore = useNotificationStore();
const { notificationList, stickyNotificationList, unreadNotificationSlugIds } =
  storeToRefs(notificationStore);
const authStore = useAuthenticationStore();
const { isAuthInitialized } = storeToRefs(authStore);
const {
  refreshNotificationData,
  loadMoreNotificationData,
  clearNotificationData,
} = notificationStore;

const hasMore = ref(true);
const isLoading = ref(true);
const isError = ref(false);
const hasLoadedOnce = ref(false);
const { t } = useComponentI18n<NotificationTranslations>(
  notificationTranslations
);
const { t: tSecurity } = useComponentI18n<SecurityAddEmailTranslations>(
  securityAddEmailTranslations
);

let visit = 0;

function invalidateVisit() {
  visit++;
}

onDeactivated(invalidateVisit);
onScopeDispose(invalidateVisit);
onActivated(() => {
  if (!hasLoadedOnce.value) {
    void loadInitialData();
  } else {
    void refreshVisibleNotifications();
  }
});

watch(isNetworkOffline, (offline) => {
  if (!offline && isActive.value && hasLoadedOnce.value)
    void refreshVisibleNotifications();
});

watch(
  unreadNotificationSlugIds,
  (ids, previous) => {
    if (isLoading.value || isError.value || !isActive.value) return;
    const known = new Set(previous);
    if (ids.some((id) => !known.has(id))) markVisibleNotificationsRead();
  },
  { flush: "post" }
);

watch(
  () => (authStore.isGuestOrLoggedIn ? authStore.userId : undefined),
  (userId) => {
    invalidateVisit();
    hasLoadedOnce.value = false;
    hasMore.value = true;
    clearNotificationData();
    if (isActive.value && userId !== undefined) void loadInitialData();
  },
  { flush: "sync" }
);

async function loadInitialData() {
  const request = ++visit;
  try {
    isLoading.value = true;
    isError.value = false;
    await refreshNotificationData();
    if (request !== visit) return;
    hasLoadedOnce.value = true;
    isLoading.value = false;
    await nextTick();
    if (request === visit) markVisibleNotificationsRead();
  } catch (error) {
    if (request !== visit) return;
    isError.value = true;
    handleNotificationRequestError({
      error,
      operation: "Failed to load notifications",
    });
  } finally {
    if (request === visit) isLoading.value = false;
  }
}

function markVisibleNotificationsRead(): void {
  const request = visit;
  void notificationStore.markVisibleNotificationsRead(
    () => request === visit && isActive.value
  );
}

async function onLoad(
  _index: number,
  done: (stop?: boolean) => void
): Promise<void> {
  const request = visit;
  try {
    const more = await loadMoreNotificationData();
    if (request === visit) hasMore.value = more;
  } catch (error) {
    if (request !== visit) return;
    hasMore.value = false;
    handleNotificationRequestError({
      error,
      operation: "Failed to load more notifications",
    });
  } finally {
    done();
  }
}

function getIconFromNotificationType(
  notificationType: RegularNotificationItem["type"]
): string {
  let icon;
  switch (notificationType) {
    case "new_opinion":
      icon = "meteor-icons:comment";
      break;
    case "opinion_vote":
      icon = "icon-park-outline:message-sent";
      break;
    case "export_started":
      icon = "mdi:clock-outline";
      break;
    case "export_completed":
      icon = "mdi:check-circle";
      break;
    case "export_failed":
      icon = "mdi:alert-circle";
      break;
    case "export_cancelled":
      icon = "mdi:cancel";
      break;
    case "import_started":
      icon = "mdi:clock-outline";
      break;
    case "import_completed":
      icon = "mdi:check-circle";
      break;
    case "import_failed":
      icon = "mdi:alert-circle";
      break;
  }
  return icon;
}

function getTitleFromNotification(
  notificationItem: DisplayNotification
): string {
  let title;
  switch (notificationItem.type) {
    case "new_opinion":
      title = t("contributedOpinion").replace(
        "{username}",
        notificationItem.username
      );
      break;
    case "opinion_vote":
      if (notificationItem.isSeed) {
        title =
          notificationItem.numVotes === 1
            ? t("seedOnePersonVoted")
            : t("seedPeopleVoted").replace(
                "{count}",
                notificationItem.numVotes.toString()
              );
      } else {
        title =
          notificationItem.numVotes === 1
            ? t("onePersonVoted")
            : t("peopleVoted").replace(
                "{count}",
                notificationItem.numVotes.toString()
              );
      }
      break;
    case "export_started":
      title = t("exportStarted");
      break;
    case "export_completed":
      title = t("exportCompleted");
      break;
    case "export_failed":
      title = t("exportFailed");
      break;
    case "export_cancelled":
      title = t("exportCancelled");
      break;
    case "import_started":
      title = t("importStarted");
      break;
    case "import_completed":
      title = t("importCompleted");
      break;
    case "import_failed":
      title = t("importFailed");
      break;
  }
  return title;
}

async function refreshVisibleNotifications() {
  const request = visit;
  try {
    if (isNetworkOffline.value || !authStore.isGuestOrLoggedIn) return;
    await refreshNotificationData();
    if (request !== visit) return;
    hasMore.value = true;
    markVisibleNotificationsRead();
  } catch (error) {
    if (request !== visit) return;
    handleNotificationRequestError({
      error,
      operation: "Failed to refresh notifications",
    });
  }
}

async function pullDownTriggered(done: () => void) {
  try {
    await refreshVisibleNotifications();
  } finally {
    done();
  }
}

function getRouteFromTarget(routeTarget: RouteTarget): RouteLocationRaw {
  switch (routeTarget.type) {
    case "opinion":
      return {
        name: "/conversation/[postSlugId]/",
        params: { postSlugId: routeTarget.conversationSlugId },
        query: { opinion: routeTarget.opinionSlugId },
      };

    case "export":
      return {
        name: "/conversation/[conversationSlugId]/export.[exportId]",
        params: {
          conversationSlugId: routeTarget.conversationSlugId,
          exportId: routeTarget.exportSlugId,
        },
      };

    case "import":
      // If import completed with conversationSlugId, go directly to conversation
      // Otherwise go to import status page
      if (routeTarget.conversationSlugId) {
        return {
          name: "/conversation/[postSlugId]/",
          params: { postSlugId: routeTarget.conversationSlugId },
        };
      } else {
        return {
          name: "/conversation/import/[importSlugId]",
          params: { importSlugId: routeTarget.importSlugId },
        };
      }
    case "settings":
      return { name: "/settings/" };
  }
}
</script>

<style lang="scss" scoped>
.notificationLink {
  text-decoration: none;
  color: inherit;
  display: block;
}

.notificationItemBase {
  display: flex;
  gap: 0.5rem;
  padding: $container-padding;
}

.securityNotification {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 1rem;
  padding: $container-padding;
  background-color: #fff4df;
  border: 1px solid #f3d59b;
  border-radius: 12px;
}

.securityCategory,
.securityAction {
  color: #8a5a00;
  font-weight: var(--font-weight-semibold);
}

.securityAction {
  text-decoration: underline;
}

.iconWrapper {
  flex-shrink: 0;
  align-self: center;
  position: relative;
}

.unreadNotification {
  background-color: #f0edff;
}

.unreadDot {
  position: absolute;
  top: 0;
  inset-inline-start: -0.3rem;
  width: 0.5rem;
  height: 0.5rem;
  background-color: $primary;
  border-radius: 50%;
}

.unreadTitle {
  font-weight: var(--font-weight-semibold);
}

.notificationRightPortion {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.messageStyle {
  font-weight: var(--font-weight-normal);
  color: #6d6a74;
}

.widthConstraint {
  max-width: 35rem;
  margin: auto;
}

.notificaitonListFlexStyle {
  display: flex;
  flex-direction: column;
  gap: $feed-flex-gap;
}

.endOfFeed {
  max-width: 15rem;
  margin: auto;
  padding: 2rem;
  text-align: center;
}

.titleStyle {
  color: $ink-darkest;
}
</style>
