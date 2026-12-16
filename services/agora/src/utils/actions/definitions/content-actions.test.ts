import type { ContentActionContext } from "src/utils/actions/core/types";
import {
  afterEach,
  assert,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { ref } from "vue";

vi.mock("pinia", () => ({
  storeToRefs: (store: object) => store,
}));

vi.mock("src/stores/authentication", () => ({
  useAuthenticationStore: () => ({ isLoggedIn: ref(true) }),
}));

vi.mock("src/stores/user", () => ({
  useUserStore: () => ({
    profileData: ref({
      userName: "participant",
      organizationList: [],
      isSiteModerator: false,
    }),
  }),
}));

vi.mock("src/utils/ui/embedMode", () => ({
  useEmbedMode: () => ({ isEmbeddedMode: () => false }),
}));

vi.mock("src/utils/processEnv", () => ({
  processEnv: { VITE_MANAGEMENT_ORIGIN: "https://manage.example" },
}));

vi.mock("src/composables/ui/useComponentI18n", () => ({
  useComponentI18n: () => ({ t: (key: string) => key, locale: ref("fr") }),
}));

import { useContentActions } from "./content-actions";

const context: ContentActionContext = {
  isSiteModerator: false,
  isLoggedIn: true,
  isEmbeddedMode: false,
  targetType: "post",
  targetId: "conversation",
};

describe("content action execution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens the selected conversation's settings without confirming a deletion locally", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const actions = useContentActions();
    const otherAction = vi.fn();
    actions.showPostActions({
      targetId: "ss_4Cg",
      conversationCapabilities: {
        canEdit: true,
        canDelete: true,
        canModerate: true,
        canClose: true,
        canReopen: true,
      },
      callbacks: {
        reportPostCallback: otherAction,
        moderatePostCallback: otherAction,
        moderationHistoryCallback: otherAction,
        copyEmbedLinkCallback: otherAction,
        editConversationCallback: otherAction,
        exportConversationCallback: otherAction,
        openInAgoraCallback: null,
        shareCallback: otherAction,
        syncGitHubCallback: null,
        openConversationCallback: otherAction,
        closeConversationCallback: otherAction,
        isConversationClosed: false,
        isConversationExportAvailable: false,
      },
    });
    const review = actions.dialogState.value.actions.find(
      (action) => action.id === "reviewConversationDeletion"
    );
    assert.isDefined(review);
    await actions.executeAction(review);
    expect(open).toHaveBeenCalledWith(
      "https://manage.example/fr/manage/conversation/ss_4Cg/settings",
      "_blank",
      "noopener,noreferrer"
    );
    expect(actions.confirmationState.value.isVisible).toBe(false);
    expect(actions.dialogState.value.isVisible).toBe(false);
  });

  it("still requires confirmation before deleting a statement", async () => {
    const actions = useContentActions();
    const handler = vi.fn();
    actions.dialogState.value.context = { ...context, targetType: "comment" };
    await actions.executeAction({
      id: "delete",
      label: "Delete",
      icon: "mdi-delete",
      handler,
      isVisible: () => true,
    });
    expect(handler).not.toHaveBeenCalled();
    expect(actions.confirmationState.value.message).toBe(
      "confirmDeleteComment"
    );
    await actions.handleConfirmation();
    expect(handler).toHaveBeenCalledOnce();
  });

  it("keeps the drawer open when closeOnSelect is false", async () => {
    const handler = vi.fn();
    const contentActions = useContentActions();
    contentActions.dialogState.value = {
      isVisible: true,
      context,
      actions: [],
    };

    await contentActions.executeAction({
      id: "conversationEmailUpdates",
      label: "Receive email updates for this conversation",
      icon: "mdi-email-outline",
      closeOnSelect: false,
      handler,
      isVisible: () => true,
    });

    expect(handler).toHaveBeenCalledWith(context);
    expect(contentActions.dialogState.value).toEqual({
      isVisible: true,
      context,
      actions: [],
    });
  });

  it("continues closing ordinary actions after execution", async () => {
    const handler = vi.fn();
    const contentActions = useContentActions();
    contentActions.dialogState.value = {
      isVisible: true,
      context,
      actions: [],
    };

    await contentActions.executeAction({
      id: "share",
      label: "Share",
      icon: "mdi-share",
      handler,
      isVisible: () => true,
    });

    expect(handler).toHaveBeenCalledWith(context);
    expect(contentActions.dialogState.value).toEqual({
      isVisible: false,
      context: null,
      actions: [],
    });
  });
});
