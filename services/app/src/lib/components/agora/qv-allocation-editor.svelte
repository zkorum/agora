<script lang="ts">
  import { SvelteMap } from "svelte/reactivity";

  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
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
    totalCredits = QV_CREDIT_BUDGET,
    voteLimit,
    allowOpposition = true,
    mode,
    onread,
  }: QvAllocationEditorProps = $props();

  // Closure discards outstanding edits. A completed practice example keeps
  // its allocations on display, but no longer accepts changes.
  const locked = $derived(mode.kind === "closed");
  const overrides = $derived(
    locked
      ? undefined
      : new SvelteMap<string, Pick<QvAllocationRow, "content" | "votes">>(),
  );
  const allocations = $derived.by(() => {
    if (!overrides?.size) return rows;
    return rows.map((row) => {
      const edit = overrides.get(row.id);
      return edit?.content === row.content
        ? { ...row, votes: edit.votes }
        : row;
    });
  });
  const editable = $derived(mode.kind === "editing" || mode.kind === "saved");
  const dirty = $derived(
    allocations.some((item, index) => item.votes !== rows[index].votes),
  );
  export function resetDraft() {
    overrides?.clear();
  }
  const remainingCredits = $derived(
    getRemainingCredits({ rows: allocations, totalCredits }),
  );
  const policy = $derived({ remainingCredits, voteLimit, allowOpposition });
  // With no allowance, even one outstanding vote fills the cost square.
  const squareScale = $derived(100 / Math.sqrt(Math.max(1, totalCredits)));
  // Parsing statement documents need not run on each vote.
  const items = $derived(
    rows.map((row) => ({
      id: row.id,
      content: row.content,
      text: prioritizationItemText(row.content),
    })),
  );
  const displayRows = $derived(
    items.map((item, index): QvAllocationView => {
      // The draft retains the source order; edits only replace vote counts.
      const { votes } = allocations[index];
      return {
        ...item,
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
  rows={displayRows}
  {remainingCredits}
  {totalCredits}
  mode={ballotMode}
  {onread}
  onallocationchange={changeAllocation}
/>
