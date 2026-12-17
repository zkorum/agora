import { describe, expect, it, vi } from "vitest";

import type { ContentActionContext } from "../core/types";
import { getPostActions } from "./posts";

const context: ContentActionContext = {
  targetType: "post",
  targetId: "conversation",
  isSiteModerator: false,
  isLoggedIn: true,
  isEmbeddedMode: false,
};

function visibleActionIds({
  conversationCapabilities,
  isEmbeddedMode = false,
}: {
  conversationCapabilities: Parameters<
    typeof getPostActions
  >[0]["conversationCapabilities"];
  isEmbeddedMode?: boolean;
}): string[] {
  const handler = vi.fn();
  return getPostActions({
    conversationCapabilities,
    reportPostCallback: handler,
    moderatePostCallback: handler,
    moderationHistoryCallback: handler,
    copyEmbedLinkCallback: handler,
    reviewDeletionCallback: handler,
    editConversationCallback: handler,
    exportConversationCallback: handler,
    openInAgoraCallback: null,
    shareCallback: handler,
    syncGitHubCallback: handler,
    openConversationCallback: handler,
    closeConversationCallback: handler,
    isConversationClosed: false,
    isConversationExportAvailable: false,
    translations: {
      report: "Report",
      reviewDeletion: "Review deletion in settings",
      edit: "Edit",
      share: "Share",
      moderationHistory: "History",
      embedLink: "Embed",
      moderate: "Moderate",
      exportConversation: "Export",
      openInAgora: "Open",
      syncGitHub: "Sync",
      openConversation: "Reopen",
      closeConversation: "Close",
    },
  })
    .filter((action) => action.isVisible({ ...context, isEmbeddedMode }))
    .map((action) => action.id);
}

describe("conversation action capabilities", () => {
  it("shows edit, close and deletion review for a project owner without matching displayed attribution", () => {
    const actions = visibleActionIds({
      conversationCapabilities: {
        canEdit: true,
        canDelete: true,
        canModerate: true,
        canClose: true,
        canReopen: true,
      },
    });

    expect(actions).toEqual(
      expect.arrayContaining([
        "edit",
        "closeConversation",
        "reviewConversationDeletion",
        "syncGitHub",
      ])
    );
  });

  it("lets editors sync sources without granting delete access", () => {
    const actions = visibleActionIds({
      conversationCapabilities: {
        canEdit: true,
        canDelete: false,
        canModerate: true,
        canClose: true,
        canReopen: true,
      },
    });

    expect(actions).toContain("edit");
    expect(actions).toContain("closeConversation");
    expect(actions).not.toContain("reviewConversationDeletion");
    expect(actions).toContain("syncGitHub");
  });

  it("hides management actions without the corresponding capabilities", () => {
    const actions = visibleActionIds({
      conversationCapabilities: {
        canEdit: false,
        canDelete: false,
        canModerate: false,
        canClose: false,
        canReopen: false,
      },
    });

    expect(actions).not.toContain("edit");
    expect(actions).not.toContain("closeConversation");
    expect(actions).not.toContain("reviewConversationDeletion");
  });

  it("hides deletion review in embeds even for owners", () => {
    expect(
      visibleActionIds({
        isEmbeddedMode: true,
        conversationCapabilities: {
          canEdit: true,
          canDelete: true,
          canModerate: true,
          canClose: true,
          canReopen: true,
        },
      })
    ).not.toContain("reviewConversationDeletion");
  });
});
