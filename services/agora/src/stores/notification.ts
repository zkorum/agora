import { defineStore } from "pinia";
import type {
  RegularNotificationItem,
  SecurityAddEmailNotification,
} from "src/shared/types/zod";
import { useNotificationApi } from "src/utils/api/notification/notification";
import {
  type DisplayNotification,
  transformNotification,
  transformNotifications,
} from "src/utils/notification/transform";
import { computed, ref } from "vue";

import { useAuthenticationStore } from "./authentication";

export const useNotificationStore = defineStore("notification", () => {
  const { fetchNotifications, markNotificationsAsRead } = useNotificationApi();
  const authStore = useAuthenticationStore();

  const notificationList = ref<DisplayNotification[]>([]);
  const stickyNotificationList = ref<SecurityAddEmailNotification[]>([]);
  const unreadNotificationSlugIds = computed(() =>
    notificationList.value
      .filter((item) => !item.isRead)
      .map((item) => item.slugId)
  );
  const numNewNotifications = computed(
    () =>
      unreadNotificationSlugIds.value.length +
      stickyNotificationList.value.length
  );
  const pendingReads = new Map<string, () => boolean>();
  let listGeneration = 0;
  let sessionGeneration = 0;
  let latestRefreshRequest = 0;

  function mergeNotifications({
    fetchedNotifications,
    currentNotifications,
  }: {
    fetchedNotifications: DisplayNotification[];
    currentNotifications: DisplayNotification[];
  }): DisplayNotification[] {
    const notificationsBySlug = new Map(
      fetchedNotifications.map((notification) => [
        notification.slugId,
        notification,
      ])
    );

    for (const notification of currentNotifications) {
      notificationsBySlug.set(notification.slugId, notification);
    }

    return [...notificationsBySlug.values()].sort(
      (left, right) =>
        new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
    );
  }

  async function refreshNotificationData(): Promise<void> {
    const requestId = latestRefreshRequest + 1;
    latestRefreshRequest = requestId;
    const requestListGeneration = listGeneration;
    const requestSessionGeneration = sessionGeneration;
    const response = await fetchNotifications(undefined);
    if (
      requestSessionGeneration !== sessionGeneration ||
      requestId !== latestRefreshRequest
    ) {
      return;
    }

    const fetchedNotifications = transformNotifications(
      response.notificationList
    );
    stickyNotificationList.value = response.stickyNotificationList;
    notificationList.value =
      requestListGeneration === listGeneration
        ? fetchedNotifications
        : mergeNotifications({
            fetchedNotifications,
            currentNotifications: notificationList.value,
          });
    listGeneration += 1;
  }

  async function loadMoreNotificationData(): Promise<boolean> {
    const lastSlugId = notificationList.value.at(-1)?.slugId;
    const requestListGeneration = listGeneration;
    const requestSessionGeneration = sessionGeneration;
    const response = await fetchNotifications(lastSlugId);
    if (requestSessionGeneration !== sessionGeneration) {
      return false;
    }

    const fetchedNotifications = transformNotifications(
      response.notificationList
    );
    if (requestListGeneration === listGeneration) {
      notificationList.value.push(...fetchedNotifications);
    } else {
      notificationList.value = mergeNotifications({
        fetchedNotifications,
        currentNotifications: notificationList.value,
      });
    }
    listGeneration += 1;

    return response.notificationList.length > 0;
  }

  function hasNotification(slugId: string): boolean {
    return notificationList.value.some((n) => n.slugId === slugId);
  }

  function addNewNotification(notification: RegularNotificationItem) {
    if (hasNotification(notification.slugId)) return;
    const transformed = transformNotification(notification);
    notificationList.value.unshift(transformed);
    listGeneration += 1;
  }

  async function markVisibleNotificationsRead(isCurrentVisit: () => boolean) {
    const userId = authStore.userId;
    if (
      !authStore.isGuestOrLoggedIn ||
      userId === undefined ||
      !isCurrentVisit()
    )
      return;
    const session = sessionGeneration;
    const isSameAccount = () =>
      session === sessionGeneration &&
      authStore.isGuestOrLoggedIn &&
      authStore.userId === userId;
    const isCurrent = () => isSameAccount() && isCurrentVisit();
    const ids = unreadNotificationSlugIds.value.filter(
      (id) => !pendingReads.get(id)?.()
    );
    for (const id of ids) pendingReads.set(id, isCurrent);
    try {
      for (let offset = 0; offset < ids.length && isCurrent(); offset += 20) {
        const notificationSlugIds = ids.slice(offset, offset + 20);
        const saved = await markNotificationsAsRead({
          notificationSlugIds,
          isCurrent,
        });
        if (!saved || !isSameAccount()) return;
        const confirmed = new Set(notificationSlugIds);
        for (const item of notificationList.value) {
          if (confirmed.has(item.slugId)) item.isRead = true;
        }
        listGeneration += 1;
      }
    } finally {
      for (const id of ids) {
        if (pendingReads.get(id) === isCurrent) pendingReads.delete(id);
      }
    }
  }

  function clearNotificationData() {
    notificationList.value = [];
    stickyNotificationList.value = [];
    pendingReads.clear();
    listGeneration += 1;
    sessionGeneration += 1;
    latestRefreshRequest += 1;
  }

  return {
    refreshNotificationData,
    loadMoreNotificationData,
    clearNotificationData,
    addNewNotification,
    hasNotification,
    unreadNotificationSlugIds,
    markVisibleNotificationsRead,
    numNewNotifications,
    notificationList,
    stickyNotificationList,
  };
});
