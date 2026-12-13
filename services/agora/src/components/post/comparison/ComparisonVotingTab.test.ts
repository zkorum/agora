import type {
  ComparisonSaveResponse,
  ConversationParticipationStatus,
} from "src/shared/types/dto";
import type { ExtendedConversationDisplayData } from "src/shared/types/zod";
import type { useComparisonSaveMutation } from "src/utils/api/comparison/useComparisonQueries";
import { participationRejectionFixture } from "src/utils/api/participation/participationTestFixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computed,
  createApp,
  defineComponent,
  h,
  KeepAlive,
  nextTick,
  ref,
} from "vue";
import { createI18n } from "vue-i18n";

type SaveParams = Parameters<
  ReturnType<typeof useComparisonSaveMutation>["mutateAsync"]
>[0];

const mocks = vi.hoisted(() => ({
  save: vi.fn<(params: SaveParams) => Promise<ComparisonSaveResponse>>(),
  notify: vi.fn(),
  onboarding: vi.fn(),
}));
vi.mock("./ComparisonStatementComposer.vue", () => ({
  default: { template: "<div />" },
}));
const status = ref<ConversationParticipationStatus>({ status: "ready" });
const viewerId = ref<string | undefined>("user");
const isVisible = ref(true);
const unavailableSlugId = ref<string | undefined>();
let initialCandidates = ["a", "b"];
let catalogSlugIds = ["a", "b", "c", "d"];
let loadFailed = false;
let showTranslation = false;

vi.mock("@tanstack/vue-query", () => ({
  useQueryClient: () => ({ setQueryData: vi.fn() }),
}));
vi.mock("pinia", () => ({ storeToRefs: (store: object) => store }));
vi.mock("quasar", () => ({ useQuasar: () => ({ dialog: vi.fn() }) }));
vi.mock("src/stores/authentication", () => ({
  useAuthenticationStore: () => ({ userId: viewerId, isGuest: false }),
}));
vi.mock("src/utils/query/viewerScope", () => ({
  useViewerQueryScope: () => ref("user"),
}));
vi.mock("src/utils/ui/notify", () => ({
  useNotify: () => ({ showNotifyMessage: mocks.notify }),
}));
vi.mock("src/composables/conversation/useParticipationGate", () => ({
  useParticipationGate: () => ({
    participationStatus: status,
    openParticipationOnboarding: mocks.onboarding,
    captureParticipationAction: () => ({
      isCurrent: () => true,
      handleBlockedReason: vi.fn(),
    }),
  }),
}));
vi.mock("src/utils/api/comparison/comparison", () => ({
  useComparisonApi: () => ({ loadComparisonResponse: vi.fn() }),
}));
vi.mock("src/utils/translation/useRankingItemDisplayContent", () => ({
  useRankingItemDisplayContent: ({
    displayContent,
  }: {
    displayContent: () => { content: { content: string } };
  }) => {
    const mode = ref("original");
    return {
      displayedHtml: computed(() =>
        displayContent().content.content.startsWith(
          `Statement ${unavailableSlugId.value}`
        )
          ? ""
          : mode.value === "translated"
            ? "Translated statement ".repeat(25)
            : displayContent().content.content
      ),
      translationPreview: computed(() =>
        showTranslation
          ? {
              mode: mode.value,
              translationStatus: "completed",
              sourceLanguageLabel: "French",
            }
          : undefined
      ),
      setTranslationMode: (nextMode: string) => {
        mode.value = nextMode;
      },
    };
  },
}));
vi.mock("src/components/translation/ContentTranslationControl.vue", () => ({
  default: defineComponent({
    emits: ["update:modelValue"],
    setup:
      (_props, { emit }) =>
      () =>
        h(
          "button",
          {
            "data-testid": "translate",
            onClick: () => emit("update:modelValue", "translated"),
          },
          "Translate"
        ),
  }),
}));
vi.mock("src/components/ui-library/ZKHtmlContent.vue", () => ({
  default: defineComponent({
    props: { htmlBody: { type: String, required: true } },
    setup: (props) => () => h("div", String(props.htmlBody)),
  }),
}));
vi.mock("./ComparisonStatementDialog.vue", () => ({
  default: defineComponent({
    props: { modelValue: Boolean },
    setup: (props) => () =>
      props.modelValue
        ? h("div", { "data-testid": "details" }, "Details")
        : null,
  }),
}));
vi.mock("./ComparisonCandidateCardContent.vue", () => ({
  default: defineComponent({
    setup: (_props, { expose }) => {
      expose({ isTruncated: () => false });
      return () => h("div", "BWS content");
    },
  }),
}));
vi.mock("src/components/post/voting/VotingSessionToolbar.vue", () => ({
  default: defineComponent({
    props: { canUndo: Boolean, isBusy: Boolean, isDisabled: Boolean },
    emits: ["undo"],
    setup:
      (props, { emit }) =>
      () =>
        h(
          "button",
          {
            "data-testid": "undo",
            disabled: !props.canUndo || props.isBusy || props.isDisabled,
            onClick: () => emit("undo"),
          },
          "Undo"
        ),
  }),
}));
vi.mock("src/components/post/analysis/common/AnalysisActionButton.vue", () => ({
  default: defineComponent(() => () => null),
}));
vi.mock("src/components/ui/ErrorRetryBlock.vue", () => ({
  default: defineComponent(() => () => h("div", { "data-testid": "error" })),
}));
vi.mock("src/components/ui/PageLoadingSpinner.vue", () => ({
  default: defineComponent(() => () => h("div", { "data-testid": "loading" })),
}));
vi.mock("src/components/ui-library/ZKBottomDialogContainer.vue", () => ({
  default: defineComponent(() => () => null),
}));
vi.mock("src/utils/api/comparison/useComparisonQueries", () => ({
  useComparisonItemsQuery: () => ({
    data: ref(
      catalogSlugIds.map((slugId) => ({
        slugId,
        displayContent: {
          status: "available",
          mode: "original",
          sourceVersion: slugId,
          content: {
            content:
              slugId === "a"
                ? "Statement a<p>Full statement details</p>"
                : `Statement ${slugId}`,
          },
          translationControl: null,
        },
        externalUrl: slugId === "a" ? "https://example.com/source" : null,
      }))
    ),
    isPending: ref(false),
    isError: ref(false),
    refetch: vi.fn(),
  }),
  useComparisonLoadQuery: () => ({
    data: ref(
      loadFailed
        ? undefined
        : {
            revision: "a".repeat(64),
            comparisons: null,
            candidateSets: [initialCandidates],
          }
    ),
    isPending: ref(false),
    isError: ref(loadFailed),
    refetch: vi.fn(),
  }),
  useComparisonSaveMutation: ({
    onRollback,
    onBlocked,
    onNetworkError,
  }: Parameters<typeof useComparisonSaveMutation>[0]) => ({
    mutateAsync: async (params: Parameters<typeof mocks.save>[0]) => {
      try {
        const response = await mocks.save(params);
        if (!response.success) {
          onRollback(params.context);
          onBlocked(response);
        }
        return response;
      } catch (error) {
        onRollback(params.context);
        onNetworkError();
        throw error;
      }
    },
  }),
}));

import ComparisonVotingTab from "./ComparisonVotingTab.vue";

function conversation({
  closed = false,
}: {
  closed?: boolean;
} = {}): ExtendedConversationDisplayData {
  return {
    metadata: {
      participantStatements: { supported: true, enabled: false },
      conversationSlugId: "example",
      conversationType: "prioritizing",
      prioritizationType: "comparisons",
      comparisonMethod: "bws",
      createdAt: new Date(),
      lastReactedAt: new Date(),
      opinionCount: 4,
      voteCount: 0,
      participantCount: 0,
      totalOpinionCount: 4,
      totalVoteCount: 0,
      totalParticipantCount: 0,
      moderatedOpinionCount: 0,
      hiddenOpinionCount: 0,
      authorUsername: "author",
      participationMode: "guest",
      isIndexed: true,
      aiLabelingEnabled: false,
      preferredOpinionGroupCount: null,
      isClosed: closed,
      isEdited: false,
      moderation: { status: "unmoderated" },
      externalSourceConfig: null,
      contentLanguageMetadata: {
        detectedDisplayLanguageCode: null,
        detectedSourceLanguageCode: null,
        detectedRawLanguageCode: null,
        detectionConfidence: null,
        autoDetectionStatus: "not_attempted",
      },
      languageSetting: {
        mode: "auto",
        languageCode: null,
        detectedLanguageCode: null,
        detectedSourceLanguageCode: null,
        detectedRawLanguageCode: null,
        detectionConfidence: null,
        autoDetectionStatus: "not_attempted",
      },
      multilingualSetting: {
        additionalLanguageCodes: [],
        dynamicTranslationEnabled: false,
      },
    },
    interaction: {
      hasVoted: false,
      votedIndex: 0,
      conversationCapabilities: {
        canEdit: false,
        canDelete: false,
        canModerate: false,
        canClose: false,
        canReopen: false,
      },
    },
  };
}

let app: ReturnType<typeof createApp> | undefined;
function mount(data = conversation()) {
  const container = document.createElement("div");
  document.body.append(container);
  app = createApp({
    setup: () => () =>
      h(KeepAlive, () =>
        isVisible.value
          ? h(ComparisonVotingTab, {
              conversationData: data,
              onViewAnalysis: vi.fn(),
            })
          : null
      ),
  });
  app.use(createI18n({ legacy: false, locale: "en" }));
  app.component(
    "QDialog",
    defineComponent(() => () => null)
  );
  app.component(
    "QBtn",
    defineComponent({
      props: { label: { type: String, default: "" } },
      setup: (props) => () => h("button", String(props.label)),
    })
  );
  app.component(
    "QIcon",
    defineComponent(() => () => h("span"))
  );
  app.component(
    "QSpinnerDots",
    defineComponent(() => () => h("span"))
  );
  app.provide("registerChildRefreshHandler", () => () => undefined);
  app.mount(container);
  return container;
}
async function flush() {
  for (let i = 0; i < 8; i++) await nextTick();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  initialCandidates = ["a", "b"];
  catalogSlugIds = ["a", "b", "c", "d"];
  loadFailed = false;
  showTranslation = false;
  isVisible.value = true;
  viewerId.value = "user";
  unavailableSlugId.value = undefined;
  status.value = { status: "ready" };
  mocks.save.mockResolvedValue({
    success: true,
    revision: "b".repeat(64),
    candidateSets: [["c", "d"]],
  });
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("BWS voting content", () => {
  it.each([[], ["a"]])(
    "preserves the empty/single-statement message (%j)",
    (...slugIds) => {
      catalogSlugIds = slugIds;
      initialCandidates = [];
      const container = mount();
      expect(container.querySelector('[data-testid="error"]')).toBeNull();
      expect(container.textContent).toContain(
        slugIds.length === 0
          ? "No statements to rank yet."
          : "At least 2 statements are needed for ranking."
      );
    }
  );

  it("preserves BWS best-then-worst behavior", async () => {
    initialCandidates = ["a", "b", "c", "d"];
    const container = mount(conversation());
    await flush();
    expect(container.querySelector(".step-indicator")).not.toBeNull();
    const cards = container.querySelectorAll<HTMLElement>(".candidate-card");
    cards.item(1).click();
    await flush();
    expect(mocks.save).not.toHaveBeenCalled();
    cards.item(2).click();
    await flush();
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        comparisons: [{ best: "b", worst: "c", set: ["a", "b", "c", "d"] }],
      })
    );
    await vi.advanceTimersByTimeAsync(400);
  });

  it("restores a rejected pair across onboarding and waits for explicit submission", async () => {
    initialCandidates = ["a", "b", "c", "d"];
    const rejection = participationRejectionFixture(
      "email_update_choice_required"
    );
    mocks.save.mockResolvedValueOnce(rejection);
    const container = mount();
    await flush();
    const cards = container.querySelectorAll<HTMLElement>(".candidate-card");
    cards.item(1).click();
    await flush();
    cards.item(2).click();
    await flush();
    status.value = rejection.participationStatus;
    isVisible.value = false;
    await vi.advanceTimersByTimeAsync(400);
    status.value = { status: "ready" };
    isVisible.value = true;
    await flush();
    expect(container.querySelector(".selected-best")).toBe(cards.item(1));
    expect(container.querySelector(".selected-worst")).toBe(cards.item(2));
    expect(mocks.save).toHaveBeenCalledOnce();
    const submit = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Submit vote"
    );
    if (!submit) throw new Error("Missing submit action");
    submit.click();
    await vi.advanceTimersByTimeAsync(400);
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[1]?.[0].comparisons).toEqual([
      { best: "b", worst: "c", set: ["a", "b", "c", "d"] },
    ]);
  });
});
