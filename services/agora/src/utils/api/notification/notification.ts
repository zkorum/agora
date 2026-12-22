import type { ApiV1NotificationFetchPostRequest } from "src/api";
import { DefaultApiAxiosParamCreator, DefaultApiFactory } from "src/api";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { Dto, type FetchNotificationsResponse } from "src/shared/types/dto";

import { buildAuthorizationHeader } from "../../crypto/ucan/operation";
import { useNotify } from "../../ui/notify";
import { api } from "../client";
import { useCommonApi } from "../common";
import { getErrorLogContext } from "../errorLog";
import {
  type NotificationApiTranslations,
  notificationApiTranslations,
} from "./notification.i18n";

// Responses may gain fields before a long-lived client updates. Validate known
// fields while discarding additive fields from newer API deployments.
const notificationResponseSchema = Dto.fetchNotificationsResponse.strip();

export function useNotificationApi() {
  const { buildEncodedUcan } = useCommonApi();

  const { showNotifyMessage } = useNotify();
  const { t } = useComponentI18n<NotificationApiTranslations>(
    notificationApiTranslations
  );

  async function fetchNotifications(
    lastSlugId: string | undefined
  ): Promise<FetchNotificationsResponse> {
    const params: ApiV1NotificationFetchPostRequest = {
      lastSlugId,
    };
    const { url, options } =
      await DefaultApiAxiosParamCreator().apiV1NotificationFetchPost(params);
    const encodedUcan = await buildEncodedUcan(url, options);
    const response = await DefaultApiFactory(
      undefined,
      undefined,
      api
    ).apiV1NotificationFetchPost(params, {
      headers: {
        ...buildAuthorizationHeader(encodedUcan),
      },
    });

    return notificationResponseSchema.parse(response.data);
  }

  async function markNotificationsAsRead({
    notificationSlugIds,
    isCurrent,
  }: {
    notificationSlugIds: string[];
    isCurrent: () => boolean;
  }): Promise<boolean> {
    const params = { notificationSlugIds };
    try {
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1NotificationMarkReadPost(
          params
        );
      if (!isCurrent()) return false;
      const encodedUcan = await buildEncodedUcan(url, options);
      if (!isCurrent()) return false;
      await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1NotificationMarkReadPost(params, {
        headers: {
          ...buildAuthorizationHeader(encodedUcan),
        },
      });
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      console.error(
        "Failed to mark notifications as read",
        getErrorLogContext(error)
      );
      showNotifyMessage(t("failedToMarkNotificationsRead"));
      return false;
    }
  }

  return {
    fetchNotifications,
    markNotificationsAsRead,
  };
}
