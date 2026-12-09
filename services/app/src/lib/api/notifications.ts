import { workspaceMockLoaders } from "./agora/load-projects-mock.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1NotificationFetch,
  postApiV1NotificationMarkAllRead,
} from "./generated/sdk.gen.js";
import type { PostApiV1NotificationFetchResponse } from "./generated/types.gen.js";

interface InvitationNotification {
  type: "organization_invitation";
  slugId: string;
  organizationName: string;
  createdAt: string;
  isRead: boolean;
}
export type InboxNotification =
  | PostApiV1NotificationFetchResponse["notificationList"][number]
  | InvitationNotification;
export interface NotificationPage {
  notificationList: InboxNotification[];
  stickyNotificationList: PostApiV1NotificationFetchResponse["stickyNotificationList"];
  // The preview knows its end; the HTTP API signals it with an empty page.
  hasMore?: boolean;
}

export interface PreviewInboxDetails {
  hasEmail: boolean;
  invitations: readonly {
    id: string;
    organizationName: string;
    createdAt: number;
  }[];
}

export interface NotificationSource {
  fetchPage(options: {
    lastSlugId?: string;
    signal?: AbortSignal;
  }): Promise<NotificationPage>;
  markAllRead(options: { signal?: AbortSignal }): Promise<void>;
}

export function accountNotificationSource(client: Client): NotificationSource {
  return {
    async fetchPage({ lastSlugId, signal }) {
      const { data } = await postApiV1NotificationFetch({
        client,
        body: { lastSlugId },
        signal,
        throwOnError: true,
      });
      return data;
    },
    async markAllRead({ signal }) {
      await postApiV1NotificationMarkAllRead({
        client,
        signal,
        throwOnError: true,
      });
    },
  };
}

// Use the workspace mock gate so the example inbox is absent from production.
const loadNotificationExamples = workspaceMockLoaders?.notifications;
export const createPreviewNotificationSource = loadNotificationExamples
  ? (
      readDetails: (() => PreviewInboxDetails) | undefined,
    ): NotificationSource => {
      const openedAt = Date.now();
      let acknowledgedInvitations: ReadonlySet<string> | undefined;
      return {
        async fetchPage({ lastSlugId }) {
          const { sampleNotificationPage } = await loadNotificationExamples();
          return sampleNotificationPage({
            openedAt,
            acknowledgedInvitations,
            lastSlugId,
            details: readDetails?.(),
          });
        },
        markAllRead() {
          acknowledgedInvitations = new Set(
            readDetails?.().invitations.map(({ id }) => id),
          );
          return Promise.resolve();
        },
      };
    }
  : undefined;
