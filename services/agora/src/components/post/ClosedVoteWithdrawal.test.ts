import { QueryClient, useQuery, VueQueryPlugin } from "@tanstack/vue-query";
import PrimeVue from "primevue/config";
import type { UserVote } from "src/composables/opinion/types";
import { getUserVotesQueryKey } from "src/utils/query/conversationQueryKeys";
import type * as ViewerScope from "src/utils/query/viewerScope";
import { expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref } from "vue";
import { createI18n } from "vue-i18n";

import ClosedVoteWithdrawal from "./ClosedVoteWithdrawal.vue";
import CommentActionBar from "./comments/group/item/CommentActionBar.vue";

const viewer = ref({ kind: "viewer", userId: "alice" });
const withdraw = vi.fn();
vi.mock("src/utils/query/viewerScope", async (original) => ({
  ...(await original<typeof ViewerScope>()),
  useViewerQueryScope: () => viewer,
}));
vi.mock("src/utils/api/vote", () => ({
  useBackendVoteApi: () => ({
    getClosedVoteWithdrawalStatus: () =>
      Promise.resolve({ available: true, closeEpoch: "first-close" }),
    withdrawClosedVote: withdraw,
  }),
}));
vi.mock("src/utils/ui/notify", () => ({
  useNotify: () => ({ showNotifyMessage: vi.fn() }),
}));
vi.mock("src/composables/conversation/useParticipationGate", () => ({
  useParticipationGate: () => ({}),
}));
vi.mock("src/utils/api/post/useConversationQuery", () => ({
  useInvalidateConversationQuery: () => ({}),
}));
vi.mock("src/utils/api/vote/useVoteQueries", () => ({
  useUserClusteringSession: () => ({ isUserClusteredInSession: () => false }),
}));
vi.mock("src/components/ui-library/ZKBottomDialogContainer.vue", () => ({
  default: { template: "<div><slot /></div>" },
}));

it("only withdraws the selected vote and requires fresh confirmation after a viewer switch", async () => {
  const client = new QueryClient();
  const conversationSlugId = "votes001";
  const queryKey = getUserVotesQueryKey({
    conversationSlugId,
    voterId: "alice",
  });
  const otherVote: UserVote = {
    opinionSlugId: "other001",
    votingAction: "agree",
  };
  client.setQueryData<UserVote[]>(queryKey, [
    { opinionSlugId: "first001", votingAction: "pass" },
    otherVote,
  ]);
  const castVote = vi.fn();
  const app = createApp({
    setup() {
      const withdrawal = ref<InstanceType<typeof ClosedVoteWithdrawal>>();
      const votes = useQuery<UserVote[]>({ queryKey, enabled: false });
      return () => {
        const userVotes = votes.data.value ?? [];
        return [
          h(ClosedVoteWithdrawal, {
            ref: withdrawal,
            conversationSlugId,
            userVotes,
          }),
          h(CommentActionBar, {
            postSlugId: conversationSlugId,
            sourceVersion: "version",
            commentItem: {
              opinionSlugId: "first001",
              opinion: "An opinion",
              createdAt: new Date(),
              updatedAt: new Date(),
              sourceLanguageCode: "en",
              username: "author",
              moderation: { status: "unmoderated" },
              isSeed: false,
              numParticipants: 1,
              numAgrees: 0,
              numDisagrees: 0,
              numPasses: 1,
            },
            isVotingDisabled: true,
            showVoteResults: true,
            onViewAnalysis: vi.fn(),
            votingUtilities: {
              userVotes,
              castVote,
              requestWithdrawal: withdrawal.value?.requestWithdrawal,
            },
          }),
        ];
      };
    },
  });
  app.use(VueQueryPlugin, { queryClient: client });
  app.use(PrimeVue);
  app.use(createI18n({ legacy: false, locale: "en", messages: {} }));
  app.component("QDialog", {
    props: { modelValue: Boolean },
    template: '<section v-if="modelValue" role="dialog"><slot /></section>',
  });
  const root = document.createElement("div");
  app.mount(root);
  try {
    const open = () =>
      root.querySelector<HTMLButtonElement>("button:enabled")?.click();
    const dialog = () => root.querySelector('[role="dialog"]');
    await vi.waitFor(() =>
      expect(root.querySelectorAll("button:enabled")).toHaveLength(1)
    );
    expect(
      root.querySelector("button:enabled")?.getAttribute("aria-pressed")
    ).toBe("true");
    open();
    await nextTick();
    expect(dialog()?.textContent).toContain("Withdraw this vote?");
    viewer.value = { ...viewer.value, userId: "bob" };
    viewer.value = { ...viewer.value, userId: "alice" };
    await nextTick();
    expect(dialog()).toBeNull();
    expect(withdraw).not.toHaveBeenCalled();
    open();
    await nextTick();
    const confirm = Array.from(dialog()?.querySelectorAll("button") ?? []).find(
      (button) => button.textContent?.includes("Withdraw vote")
    );
    expect(confirm).toBeDefined();
    confirm?.click();
    await vi.waitFor(() =>
      expect(client.getQueryData(queryKey)).toEqual([otherVote])
    );
    expect(root.querySelectorAll("button:enabled")).toHaveLength(0);
    expect(castVote).not.toHaveBeenCalled();
    expect(withdraw).toHaveBeenCalledExactlyOnceWith({
      request: {
        conversationSlugId: "votes001",
        closeEpoch: "first-close",
        expectedViewerId: "alice",
        target: { kind: "mapping", opinionSlugId: "first001" },
      },
      isCurrent: expect.any(Function),
    });
  } finally {
    app.unmount();
    client.clear();
  }
});
