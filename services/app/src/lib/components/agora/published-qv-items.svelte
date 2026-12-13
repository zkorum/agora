<script lang="ts">
  import type { PublishedQvSetup } from "#lib/api/published-qv.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import Button from "$ui/shared/button.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import EditorDialog from "./editor-dialog.svelte";
  import {
    itemLabel,
    type ItemPlan,
    orderLabel,
    planQvItems,
    projectItems,
    qvLockMessage,
    type UndoItem,
  } from "./published-prioritization-review.js";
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
  let edit = $state.raw<{
    original: PublishedQvSetup["itemSet"];
    opening: AuthoringContent["statements"];
    content: AuthoringContent;
  }>();
  const statements = $derived(
    projectItems({
      saved: itemSet.items.map(({ slugId: id, content }) => ({ id, content })),
      plan,
    }),
  );
  const staged = $derived(new Map(plan.items.map((row) => [row.id, row])));
  const visible = $derived(new Set(statements.map((row) => row.id)));
  const dirty = $derived.by(() => {
    if (!edit) return false;
    const { opening, content } = edit;
    return (
      content.statements.length !== opening.length ||
      content.statements.some(
        (row, i) =>
          row.id !== opening[i]?.id || row.content !== opening[i]?.content,
      )
    );
  });
  const hasNew = $derived.by(() => {
    if (!edit) return false;
    const saved = new Set(edit.original.items.map((row) => row.slugId));
    return edit.content.statements.some((row) => !saved.has(row.id));
  });
  let opener = $state<HTMLButtonElement | HTMLAnchorElement | null>(null);

  function undo(target: UndoItem) {
    if (target === "order") plan = { items: plan.items };
    else if (typeof target !== "string")
      plan = { ...plan, items: plan.items.filter((item) => item !== target) };
  }
  export function proposal() {
    return { plan, undo };
  }
  export function editing() {
    return !!edit;
  }
  export function previewParticipation() {
    return { statements, allowParticipantStatements: false };
  }
  export function discardPreview() {
    edit = undefined;
    plan = { items: [] };
  }
  function show() {
    if (busy || lock || stale || conflict) return;
    edit = {
      original: itemSet,
      opening: statements,
      content: { statements, responses: [], format: [] },
    };
  }
  function done() {
    if (busy || lock || !edit) return;
    if (dirty)
      plan = planQvItems({
        original: edit.original,
        statements: edit.content.statements,
      });
    edit = undefined;
  }
</script>

<SettingRow
  title={m.authoring_opposition()}
  icon="qv"
  checked={allowOpposition}
  disabled
/>
<h2 class="text-title-sm font-semibold"
  >{m.prioritization_analysis_statements()}</h2
>
{#if lock}
  <p role="status">{lock}</p>
{/if}
<ol class="grid list-decimal gap-3 ps-6">
  {#each statements as row (row.id)}
    {@const change = staged.get(row.id)}
    <li>
      <PrioritizationItemContent content={row.content} />
      {#if change}
        <Button
          variant="quiet"
          disabled={busy}
          aria-label={`${m.published_activity_review_undo()} · ${prioritizationItemText(row.content)}`}
          onclick={() => {
            undo(change);
          }}>{m.published_activity_review_undo()}</Button
        >
      {/if}
    </li>
  {/each}
</ol>
{#each plan.items as item (item.id)}
  {#if !visible.has(item.id)}
    <div class="grid gap-1">
      <PrioritizationItemContent content={item.mine ?? item.original ?? ""} />
      <Button
        variant="quiet"
        class="justify-self-start"
        disabled={busy}
        onclick={() => {
          undo(item);
        }}>{m.published_activity_review_undo()} · {itemLabel(item)}</Button
      >
    </div>
  {/if}
{/each}
{#if plan.order}
  <Button
    class="justify-self-start"
    variant="quiet"
    disabled={busy}
    onclick={() => {
      undo("order");
    }}>{m.published_activity_review_undo()} · {orderLabel()}</Button
  >
{/if}
{#if !lock}
  <Button
    bind:ref={opener}
    class="justify-self-start"
    variant="neutral"
    aria-haspopup="dialog"
    disabled={busy || stale || conflict}
    onclick={show}>{m.authoring_seed_items()}</Button
  >
{/if}

<EditorDialog
  bind:open={
    () => edit !== undefined,
    (next) => {
      if (!next) edit = undefined;
    }
  }
  {dirty}
  {busy}
  {dir}
  title={m.authoring_seed_items()}
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      if (!opener?.isConnected) return;
      event.preventDefault();
      opener.focus();
    },
  }}
>
  {#if edit}
    <SeedContentPanel
      content={edit.content}
      participation={{
        kind: "prioritizing",
        method: "qv",
        allowParticipantStatements: false,
        allowOpposition,
      }}
      linkedSourceId={undefined}
      preparingMappingStatements={false}
      pending={busy}
      status={lock ? "closed" : "open"}
      {dir}
      reorderable={!hasNew}
      onchange={(content: AuthoringContent) => {
        if (!edit || busy || lock) return false;
        edit = { ...edit, content };
        return true;
      }}
      onparticipation={() => false}
    />
    {#if lock}<p role="status">{lock}</p>{/if}
  {/if}
  {#snippet footer(close: () => void)}
    <Button variant="neutral" disabled={busy} onclick={close}
      >{m.project_create_cancel()}</Button
    >
    <Button variant="solid" disabled={busy || !!lock} onclick={done}
      >{m.authoring_done()}</Button
    >
  {/snippet}
</EditorDialog>
