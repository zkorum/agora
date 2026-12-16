<template>
  <ZKConfirmDialog
    v-model="showConfirmation"
    :title="t('title')"
    :message="t('message')"
    :actions="actions"
    @confirm="withdraw"
  />
</template>

<script setup lang="ts">
import {
  type InvalidateQueryFilters,
  useQuery,
  useQueryClient,
} from "@tanstack/vue-query";
import type { ConfirmDialogActions } from "src/components/ui-library/ZKConfirmDialog.types";
import ZKConfirmDialog from "src/components/ui-library/ZKConfirmDialog.vue";
import type { UserVote } from "src/composables/opinion/types";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { refreshClosedAnalysisSelection } from "src/utils/analysis/refreshClosedAnalysisSelection";
import { useBackendVoteApi } from "src/utils/api/vote";
import { getUserVotesQueryKey } from "src/utils/query/conversationQueryKeys";
import { useViewerQueryScope } from "src/utils/query/viewerScope";
import { useNotify } from "src/utils/ui/notify";
import {
  computed,
  onActivated,
  onDeactivated,
  onUnmounted,
  ref,
  watch,
} from "vue";

import { closedVoteWithdrawalTranslations } from "./ClosedVoteWithdrawal.i18n";

const props = defineProps<{
  conversationSlugId: string;
  userVotes: readonly UserVote[];
}>();
const { t } = useComponentI18n(closedVoteWithdrawalTranslations);
const { showNotifyMessage } = useNotify();
const viewerScope = useViewerQueryScope();
const active = ref(true);
const api = useBackendVoteApi();
const queryClient = useQueryClient();
const queryKey = computed(
  () =>
    [
      "closed-vote-withdrawal",
      props.conversationSlugId,
      viewerScope.value,
    ] as const
);
const status = useQuery({
  queryKey,
  enabled: computed(
    () => active.value && viewerScope.value.userId !== undefined
  ),
  queryFn: async ({ queryKey, signal }) =>
    await api.getClosedVoteWithdrawalStatus({
      conversationSlugId: queryKey[1],
      signal,
    }),
  retry: false,
});
const withdrawing = ref(false);
const confirmation = ref<{
  vote: UserVote;
  closeEpoch: string;
  expectedViewerId: string;
}>();
const requestWithdrawal = computed(() =>
  active.value &&
  viewerScope.value.userId !== undefined &&
  status.data.value?.available === true &&
  !withdrawing.value
    ? openConfirmation
    : undefined
);
defineExpose({ requestWithdrawal });
const showConfirmation = computed({
  get: () => confirmation.value !== undefined,
  set: (open: boolean) => {
    if (!open) confirmation.value = undefined;
  },
});
const actions = computed(
  () =>
    ({
      cancel: { label: t("cancel"), appearance: "secondary-outlined" },
      confirm: { label: t("withdraw"), appearance: "danger" },
    }) satisfies ConfirmDialogActions
);
let scopeVersion = 0;
watch(
  [() => viewerScope.value.userId, () => props.conversationSlugId],
  resetConfirmation,
  { flush: "sync" }
);
watch([status.data, () => props.userVotes], () => {
  const current = status.data.value;
  const pending = confirmation.value;
  if (
    pending !== undefined &&
    (current?.available !== true ||
      current.closeEpoch !== pending.closeEpoch ||
      !isSelected(pending.vote))
  )
    confirmation.value = undefined;
});
onActivated(() => {
  active.value = true;
});
onDeactivated(deactivate);
onUnmounted(deactivate);

function deactivate(): void {
  active.value = false;
  resetConfirmation();
}

function resetConfirmation(): void {
  scopeVersion++;
  confirmation.value = undefined;
  withdrawing.value = false;
}

function isSelected(vote: UserVote): boolean {
  return props.userVotes.some(
    (current) =>
      current.opinionSlugId === vote.opinionSlugId &&
      current.votingAction === vote.votingAction
  );
}

function openConfirmation(vote: UserVote): void {
  const userId = viewerScope.value.userId;
  const current = status.data.value;
  if (
    !active.value ||
    userId === undefined ||
    current?.available !== true ||
    withdrawing.value ||
    !isSelected(vote)
  )
    return;
  confirmation.value = {
    vote,
    closeEpoch: current.closeEpoch,
    expectedViewerId: userId,
  };
}

async function withdraw(): Promise<void> {
  const pending = confirmation.value;
  if (pending === undefined || withdrawing.value) return;
  const { vote, closeEpoch, expectedViewerId } = pending;
  const { conversationSlugId } = props;
  const version = scopeVersion;
  const isCurrent = () =>
    active.value &&
    version === scopeVersion &&
    props.conversationSlugId === conversationSlugId &&
    viewerScope.value.userId === expectedViewerId;
  const current = status.data.value;
  if (
    !isCurrent() ||
    current?.available !== true ||
    current.closeEpoch !== closeEpoch ||
    !isSelected(vote)
  )
    return;
  const statusKey = queryKey.value;
  const userVotesKey = getUserVotesQueryKey({
    conversationSlugId,
    voterId: expectedViewerId,
  });
  withdrawing.value = true;
  try {
    let confirmed = false;
    try {
      await api.withdrawClosedVote({
        request: {
          conversationSlugId,
          closeEpoch,
          expectedViewerId,
          target: { kind: "mapping", opinionSlugId: vote.opinionSlugId },
        },
        isCurrent,
      });
      confirmed = true;
    } catch {
      // A lost response can still mean the vote was withdrawn. Refresh either way.
    }
    if (!confirmed && isCurrent()) showNotifyMessage(t("failure"));
    const filters: InvalidateQueryFilters[] = [
      { queryKey: statusKey, exact: true },
      { queryKey: userVotesKey },
      { queryKey: ["comments", conversationSlugId] },
      { queryKey: ["commentStats", conversationSlugId] },
    ];
    await Promise.all(
      filters.map((filter) => queryClient.cancelQueries(filter))
    );
    if (confirmed && isCurrent()) {
      queryClient.setQueryData<UserVote[]>(userVotesKey, (votes) =>
        votes?.filter((item) => item.opinionSlugId !== vote.opinionSlugId)
      );
    }
    await Promise.all([
      ...filters.map((filter) => queryClient.invalidateQueries(filter)),
      refreshClosedAnalysisSelection({ queryClient, conversationSlugId }),
    ]);
  } finally {
    if (isCurrent()) withdrawing.value = false;
  }
}
</script>
