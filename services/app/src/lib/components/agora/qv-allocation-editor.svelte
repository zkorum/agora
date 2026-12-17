<script lang="ts">
  import { SvelteMap } from "svelte/reactivity";

  import {
    canChangeAllocation,
    getRemainingCredits,
    type QvAllocationChange,
    type QvAllocationRow,
  } from "$logic/agora/qv-allocation.js";
  import QvBallot from "$ui/agora/qv-ballot.svelte";
  import type { QvAllocationView, QvBallotMode } from "$ui/agora/view-types.js";

  import { QV_CREDIT_BUDGET } from "../../../../../shared/src/utils/qv.js";
  import type { QvAllocationEditorProps } from "./view-types.js";

  let {
    rows,
    live,
    totalCredits = QV_CREDIT_BUDGET,
    showCreditBalance,
    voteLimit,
    allowOpposition = true,
    mode,
    onread,
    readingId,
  }: QvAllocationEditorProps = $props();

  // Practice owns temporary overrides. Live drafts belong to the participant
  // session so closing the ballot or changing views cannot erase them.
  const locked = $derived(mode.kind === "closed");
  const overrides = $derived(
    locked
      ? undefined
      : new SvelteMap<string, Pick<QvAllocationRow, "content" | "votes">>(),
  );
  const allocations = $derived.by(() => {
    if (live || !overrides?.size) return rows;
    return rows.map((row) => {
      const edit = overrides.get(row.id);
      return edit?.content === row.content
        ? { ...row, votes: edit.votes }
        : row;
    });
  });
  const editable = $derived(
    !live?.blocked && (mode.kind === "editing" || mode.kind === "saved"),
  );
  const dirty = $derived(
    live?.dirty ??
      allocations.some((item, index) => item.votes !== rows[index].votes),
  );
  export function resetDraft() {
    live?.change(undefined);
    overrides?.clear();
  }
  const remainingCredits = $derived(
    getRemainingCredits({ rows: allocations, totalCredits }),
  );
  const policy = $derived({ remainingCredits, voteLimit, allowOpposition });
  // With no allowance, even one outstanding vote fills the cost square.
  const squareScale = $derived(100 / Math.sqrt(Math.max(1, totalCredits)));
  const displayRows = $derived(
    allocations.map(({ id, content, votes }): QvAllocationView => {
      return {
        id,
        content,
        votes,
        squarePercent: Math.min(100, Math.abs(votes) * squareScale),
        fewerDisabled:
          !editable ||
          !canChangeAllocation({
            votes,
            direction: "fewer",
            ...policy,
          }),
        moreDisabled:
          !editable ||
          !canChangeAllocation({
            votes,
            direction: "more",
            ...policy,
          }),
      };
    }),
  );

  function changeAllocation({ id, direction }: QvAllocationChange): void {
    const draft = editable ? overrides : undefined;
    if (!draft) return;
    const index = allocations.findIndex((item) => item.id === id);
    if (index < 0) return;
    const row = allocations[index];
    if (
      !canChangeAllocation({
        votes: row.votes,
        direction,
        ...policy,
      })
    ) {
      return;
    }
    const votes = row.votes + (direction === "more" ? 1 : -1);
    if (live) {
      live.change(
        allocations.map((item) => (item.id === id ? { ...item, votes } : item)),
      );
      return;
    }
    if (votes === rows[index].votes) draft.delete(id);
    else draft.set(id, { content: row.content, votes });
  }

  const canSubmit = $derived(
    remainingCredits >= 0 &&
      remainingCredits < totalCredits &&
      editable &&
      (mode.kind !== "saved" || dirty) &&
      allocations.every(
        ({ votes }) =>
          (allowOpposition || votes >= 0) &&
          (voteLimit === undefined || Math.abs(votes) <= voteLimit),
      ),
  );
  const ballotMode = $derived.by((): QvBallotMode => {
    if (mode.kind !== "editing" && mode.kind !== "saved") return mode;
    const { onsubmit } = mode;
    const activate =
      onsubmit && canSubmit
        ? (trigger: HTMLElement) => {
            onsubmit({ trigger, rows: allocations });
          }
        : undefined;
    return mode.kind === "saved"
      ? {
          ...mode,
          onsubmit: activate,
          oncancel: dirty ? mode.oncancel : undefined,
        }
      : { kind: "editing", onsubmit: activate };
  });
</script>

<QvBallot
  blocked={live?.blocked}
  withdrawalBlocked={live?.withdrawalBlocked}
  feedback={live?.feedback}
  itemReading={live?.itemReading}
  slotIds={live?.slotIds}
  rows={displayRows}
  {remainingCredits}
  {totalCredits}
  {showCreditBalance}
  mode={ballotMode}
  {onread}
  {readingId}
  onallocationchange={changeAllocation}
/>
