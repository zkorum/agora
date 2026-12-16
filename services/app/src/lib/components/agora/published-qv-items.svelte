<script lang="ts">
  import type { PublishedQvSetup } from "#lib/api/published-qv.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import Button from "$ui/shared/button.svelte";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import {
    itemLabel,
    type ItemPlan,
    orderLabel,
    planQvItems,
    projectItems,
    qvLockMessage,
    type UndoItem,
  } from "./published-prioritization-review.js";
  import PublishedSeedRow from "./published-seed-row.svelte";
  import SeedContentPanel from "./seed-content-panel.svelte";

  let {
    setup,
    stale,
    conflict,
  }: {
    setup: PublishedQvSetup;
    stale: boolean;
    conflict: boolean;
  } = $props();
  const { itemSet, allowOpposition } = $derived(setup);
  const visit = getActivityPreviewVisit();
  const dir = $derived(getTextDirection());
  const busy = $derived(visit.publishedBusy);
  const lock = $derived(qvLockMessage(itemSet.editing));
  let plan = $state.raw<ItemPlan>({ items: [] });
  let opening = $state.raw<{
    original: PublishedQvSetup["itemSet"];
    content: AuthoringContent;
  }>();
  const statements = $derived(
    projectItems({
      saved: itemSet.items.map(({ slugId: id, content }) => ({ id, content })),
      plan,
    }),
  );
  const content = $derived({ statements, responses: [], format: [] });
  const visible = $derived(new Set(statements.map((row) => row.id)));
  // The API appends new statements after all surviving published statements.
  const hasNew = $derived(
    plan.items.some((item) => item.original === undefined),
  );
  const pending = $derived(busy || (!opening && (stale || conflict)));

  function undo(target: UndoItem) {
    if (target === "order") plan = { items: plan.items };
    else if (typeof target !== "string")
      plan = { ...plan, items: plan.items.filter((item) => item !== target) };
  }
  export function proposal() {
    return { plan, undo };
  }
  export function editing() {
    return !!opening;
  }
  export function previewParticipation() {
    return { statements, allowParticipantStatements: false };
  }
  export function discardPreview() {
    opening = undefined;
    plan = { items: [] };
  }
  function stage(next: AuthoringContent) {
    if (pending || lock) return false;
    plan = planQvItems({
      original: opening?.original ?? itemSet,
      statements: next.statements,
    });
    return true;
  }
</script>

{#if lock}
  <p role="status">{lock}</p>
{/if}
<SeedContentPanel
  content={opening?.content ?? content}
  participation={{
    kind: "prioritizing",
    method: "qv",
    allowParticipantStatements: false,
    allowOpposition,
  }}
  linkedSourceId={undefined}
  preparingMappingStatements={false}
  {pending}
  status={lock ? "closed" : "open"}
  {dir}
  reorderable={!hasNew && !lock}
  onchange={stage}
  onparticipation={() => false}
  oneditingchange={(editing: boolean) => {
    // Keep the exact baseline shown by a wording/removal dialog across
    // background refreshes. Review resolves any intervening changes.
    opening = editing ? { original: itemSet, content } : undefined;
  }}
/>
{#each plan.items as item (item.id)}
  {#if !visible.has(item.id)}
    <PublishedSeedRow
      {busy}
      reason={itemLabel(item)}
      onundo={() => {
        undo(item);
      }}
    >
      <PrioritizationItemContent content={item.mine ?? item.original ?? ""} />
    </PublishedSeedRow>
  {:else if item.mine !== undefined}
    <Button
      variant="quiet"
      size="control"
      class="max-w-full min-w-0 justify-self-start"
      disabled={busy}
      onclick={() => {
        undo(item);
      }}
    >
      <span
        class="
          icon-[lucide--undo-2] size-4 shrink-0
          rtl:-scale-x-100
        "
        aria-hidden="true"
      ></span>
      {m.published_activity_review_undo()} ·
      <bdi class="truncate">{prioritizationItemText(item.mine)}</bdi>
    </Button>
  {/if}
{/each}
{#if plan.order}
  <Button
    class="justify-self-start"
    variant="quiet"
    size="control"
    disabled={busy}
    onclick={() => {
      undo("order");
    }}>{m.published_activity_review_undo()} · {orderLabel()}</Button
  >
{/if}
