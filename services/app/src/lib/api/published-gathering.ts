import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementGatheringModerate,
  postApiV1ConversationManagementGatheringResponseHistory,
  postApiV1ConversationManagementGatheringResponses,
  postApiV1ConversationManagementGatheringSetup,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationManagementGatheringModerateData,
  PostApiV1ConversationManagementGatheringResponseHistoryData,
  PostApiV1ConversationManagementGatheringResponsesData,
  PostApiV1ConversationManagementGatheringResponsesResponse,
  PostApiV1ConversationManagementGatheringSetupResponse,
} from "./generated/types.gen.js";
import {
  type DeniedManagementRead,
  type PublishedActivityRead,
  publishedManagementOptions,
} from "./published-management-query.js";

const publishedGatheringSetupKey = "published-gathering-setup";
export const managedGatheringResponsesKey = "managed-gathering-responses";
type ReportsBody =
  PostApiV1ConversationManagementGatheringResponsesData["body"];
type HistoryBody =
  PostApiV1ConversationManagementGatheringResponseHistoryData["body"];

export type ManagedGatheringResponse =
  PostApiV1ConversationManagementGatheringResponsesResponse["responses"][number];
export type PublishedGatheringSetup = Extract<
  PostApiV1ConversationManagementGatheringSetupResponse,
  { kind: "gathering" }
>;

export async function moderateGatheringResponse({
  client,
  conversationSlugId,
  response,
  action,
  reason,
}: {
  client: Client;
  conversationSlugId: string;
  response: Pick<
    ManagedGatheringResponse,
    "responseSlugId" | "sourceVersion" | "moderation"
  >;
  action: PostApiV1ConversationManagementGatheringModerateData["body"]["action"];
  reason: string;
}) {
  const { data } = await postApiV1ConversationManagementGatheringModerate({
    client,
    body: {
      conversationSlugId,
      responseSlugId: response.responseSlugId,
      expectedSourceVersion: response.sourceVersion,
      expectedModeration: response.moderation ?? "active",
      action,
      reason,
    },
    throwOnError: true,
  });
  return data.success;
}

function sharesGatheringAccess({
  section,
  parameters: [kind, responseOrCursor],
  other: [key, , , otherSection, , otherKind, otherId],
  status,
}: DeniedManagementRead) {
  if (
    key !== publishedGatheringSetupKey &&
    key !== managedGatheringResponsesKey
  )
    return false;
  // A missing item or cursor doesn't establish loss of project access.
  if (status === 404 && responseOrCursor)
    return (
      otherSection === section &&
      otherKind === kind &&
      otherId === responseOrCursor
    );
  return (
    status === 401 ||
    (section === "moderation") === (otherSection === "moderation")
  );
}

export function publishedGatheringSetupOptions(scope: PublishedActivityRead) {
  return publishedManagementOptions({
    scope,
    key: publishedGatheringSetupKey,
    section: "setup",
    unavailable: { kind: "unavailable" },
    sharesAccess: sharesGatheringAccess,
    read: (options) =>
      postApiV1ConversationManagementGatheringSetup({
        ...options,
        body: { conversationSlugId: scope.conversationSlugId },
      }),
  });
}

export function managedGatheringResponsesOptions(
  scope: PublishedActivityRead & {
    view: ReportsBody["view"];
    beforeResponseSlugId?: string;
  },
) {
  const { conversationSlugId, view, beforeResponseSlugId } = scope;
  return publishedManagementOptions({
    scope,
    key: managedGatheringResponsesKey,
    section: view === "moderated" ? "moderation" : view,
    unavailable: { kind: "unavailable" },
    sharesAccess: sharesGatheringAccess,
    // Private and unlisted collections do not broadcast response activity.
    refetchInterval: view === "analysis" ? 15000 : false,
    parameters: [view, beforeResponseSlugId],
    read: (options) =>
      postApiV1ConversationManagementGatheringResponses({
        ...options,
        body: { conversationSlugId, view, beforeResponseSlugId },
      }),
  });
}

export function managedGatheringHistoryOptions(
  scope: PublishedActivityRead & {
    responseSlugId: string;
    scope: HistoryBody["scope"];
    beforeSourceVersion?: string;
  },
) {
  const { conversationSlugId, responseSlugId, beforeSourceVersion } = scope;
  const pageSize = 20;
  return publishedManagementOptions({
    scope,
    key: managedGatheringResponsesKey,
    section: scope.scope,
    unavailable: { kind: "unavailable" },
    sharesAccess: sharesGatheringAccess,
    parameters: ["history", responseSlugId, beforeSourceVersion],
    read: async (options) => {
      const { data } =
        await postApiV1ConversationManagementGatheringResponseHistory({
          ...options,
          body: {
            conversationSlugId,
            responseSlugId,
            beforeSourceVersion,
            limit: pageSize + 1,
            scope: scope.scope,
          },
        });
      const versions = data.versions.slice(0, pageSize);
      return {
        data: {
          ...data,
          versions,
          nextCursor:
            data.versions.length > pageSize
              ? versions.at(-1)?.sourceVersion
              : undefined,
        },
      };
    },
  });
}
