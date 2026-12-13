<script lang="ts">
  import type { PublishedComparisonSetup as Setup } from "#lib/api/published-comparison.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import Button from "$ui/shared/button.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import { MAX_SEED_OPINIONS_PER_SUBMISSION } from "../../../../../shared/src/seedOpinions.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import EditorDialog from "./editor-dialog.svelte";
  import {
    type ItemEdit,
    itemLabel,
    type PolicyEdit,
    projectItems,
    type UndoItem,
  } from "./published-prioritization-review.js";
  import SeedStatementEditor from "./seed-statement-editor.svelte";

  let {
    setup,
    stale,
  }: {
    setup: Setup;
    stale: boolean;
  } = $props();
  const visit = getActivityPreviewVisit();
  const dir = $derived(getTextDirection());
  let items = $state.raw<ItemEdit[]>([]);
  let policy = $state.raw<PolicyEdit>();
  const saved = $derived(
    new Map(setup.seedItems.map((row) => [row.itemSlugId, row])),
  );
  const staged = $derived(new Map(items.map((row) => [row.id, row])));
  const statements = $derived(
    projectItems({
      saved: setup.seedItems.map(({ itemSlugId: id, content }) => ({
        id,
        content,
      })),
      plan: { items },
    }),
  );
  const enabled = $derived(
    setup.participantStatements.supported &&
      (policy?.mine ?? setup.participantStatements.enabled),
  );
  const busy = $derived(visit.publishedBusy);
  const disabled = $derived(stale || busy);
  const atLimit = $derived(
    items.length >= 2 * MAX_SEED_OPINIONS_PER_SUBMISSION,
  );
  let opener: HTMLElement | undefined;
  let addButton = $state<HTMLButtonElement | HTMLAnchorElement | null>(null);
  let heading: HTMLHeadingElement | undefined;
  let edit = $state.raw<
    | {
        action: "wording";
        id?: string;
        original?: string;
        content: string;
        opening: AuthoringContent["statements"];
      }
    | { action: "remove"; id: string; original?: string; content: string }
    | { action: "policy"; change: PolicyEdit }
  >();

  function undo(target: UndoItem) {
    if (target === "policy") policy = undefined;
    else if (typeof target !== "string")
      items = items.filter((item) => item !== target);
  }
  export function proposal() {
    return { plan: { items }, policy, undo };
  }
  export function editing() {
    return !!edit;
  }
  export function discardPreview() {
    edit = undefined;
    items = [];
    policy = undefined;
  }
  export function previewParticipation() {
    return { statements, allowParticipantStatements: enabled };
  }

  function restoreFocus() {
    if (opener?.isConnected && !opener.matches(":disabled")) opener.focus();
    else if (addButton && !addButton.matches(":disabled")) addButton.focus();
    else heading?.focus();
  }
  function show({
    action,
    trigger,
    row,
  }: {
    action: "wording" | "remove";
    trigger: EventTarget | null;
    row?: AuthoringContent["statements"][number];
  }) {
    if (disabled || !setup.canManageSeedItems) return;
    if (trigger instanceof HTMLElement) opener = trigger;
    const prior = row && staged.get(row.id);
    const original = prior ? prior.original : row && saved.get(row.id)?.content;
    if (action === "wording") {
      edit = {
        action,
        original,
        id: row?.id,
        content: row?.content ?? "",
        opening: statements,
      };
    } else if (row) edit = { action, original, ...row };
  }

  function stage(mine?: string) {
    // A background read failure must not strand an open dialog. This only
    // stages a local change; Review always requires a fresh authorized read.
    if (!edit || busy) return false;
    if (edit.action === "policy") {
      if (!setup.canChangeParticipantStatements) return false;
      policy =
        edit.change.original === edit.change.mine ? undefined : edit.change;
    } else {
      if (!setup.canManageSeedItems) return false;
      const { original } = edit;
      const id = edit.id ?? generateRandomSlugId(6);
      if (mine !== undefined && saved.get(id)?.wordingRanked) return false;
      const previous = staged.get(id);
      const next = { id, original, mine };
      if (mine === original) items = items.filter((row) => row.id !== id);
      else if (previous)
        items = items.map((row) => (row === previous ? next : row));
      else if (!atLimit) items = [...items, next];
      else return false;
    }
    return true;
  }
</script>

<SettingRow
  title={m.conversation_settings_allow_opinions()}
  description={setup.participantStatements.supported
    ? m.published_comparison_contributions_help()
    : m.published_comparison_vote_only()}
  icon="plus"
  disabled={disabled || !setup.canChangeParticipantStatements}
  bind:checked={
    () => enabled,
    (mine: boolean) => {
      if (
        disabled ||
        !setup.participantStatements.supported ||
        !setup.canChangeParticipantStatements
      )
        return;
      if (document.activeElement instanceof HTMLElement)
        opener = document.activeElement;
      edit = {
        action: "policy",
        change: {
          original: policy?.original ?? setup.participantStatements.enabled,
          mine,
        },
      };
    }
  }
/>
{#if policy}
  <Button
    class="justify-self-start"
    variant="quiet"
    disabled={busy}
    onclick={() => {
      undo("policy");
    }}
    >{m.published_activity_review_undo()} · {m.conversation_settings_allow_opinions()}</Button
  >
{/if}

<h2
  {@attach (element: HTMLHeadingElement) => {
    heading = element;
  }}
  tabindex="-1"
  class="text-title-sm font-semibold"
>
  {m.prioritization_analysis_statements()}
</h2>
<ol class="grid list-decimal gap-3 ps-6">
  {#each statements as row (row.id)}
    {@const ranked = saved.get(row.id)?.wordingRanked === true}
    {@const change = staged.get(row.id)}
    <li>
      <PrioritizationItemContent content={row.content} />
      {#if ranked}
        <p class="text-sm">{m.published_comparison_wording_ranked()}</p>
      {/if}
      <div class="flex flex-wrap gap-2">
        {#if setup.canManageSeedItems}
          <Button
            variant="quiet"
            disabled={disabled || ranked || (atLimit && !change)}
            aria-haspopup="dialog"
            onclick={(event: MouseEvent) => {
              show({ action: "wording", row, trigger: event.currentTarget });
            }}>{m.authoring_edit_statement()}</Button
          >
          <Button
            variant="quiet"
            disabled={disabled || (atLimit && !change)}
            aria-haspopup="dialog"
            onclick={(event: MouseEvent) => {
              show({ action: "remove", row, trigger: event.currentTarget });
            }}>{m.authoring_delete_statement()}</Button
          >
        {/if}
        {#if change}
          <Button
            variant="quiet"
            disabled={busy}
            onclick={() => {
              undo(change);
            }}
            aria-label={`${m.published_activity_review_undo()} · ${prioritizationItemText(row.content)}`}
            >{m.published_activity_review_undo()}</Button
          >
        {/if}
      </div>
    </li>
  {/each}
</ol>
{#each items as item (item.id)}
  {#if item.mine === undefined || (item.original !== undefined && !saved.has(item.id))}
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
{#if setup.canManageSeedItems}
  <Button
    bind:ref={addButton}
    class="justify-self-start"
    variant="neutral"
    disabled={disabled || atLimit}
    aria-haspopup="dialog"
    onclick={(event: MouseEvent) => {
      show({ action: "wording", trigger: event.currentTarget });
    }}>{m.authoring_add_statement()}</Button
  >
{/if}

{#if edit?.action === "wording"}
  <SeedStatementEditor
    statements={edit.opening}
    initialId={edit.id}
    initialValue={edit.content}
    prioritizing
    readOnly={!setup.canManageSeedItems ||
      (!!edit.id && saved.get(edit.id)?.wordingRanked === true)}
    pending={busy}
    canAdd={!atLimit}
    {dir}
    onsave={({ content }: { content: string }) => stage(content)}
    onclose={() => {
      edit = undefined;
    }}
    returnFocus={restoreFocus}
  />
{:else if edit}
  <EditorDialog
    bind:open={
      () => !!edit,
      (next) => {
        if (!next) edit = undefined;
      }
    }
    dirty={false}
    {busy}
    {dir}
    title={edit.action === "policy"
      ? m.conversation_settings_allow_opinions()
      : m.authoring_delete_statement()}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        event.preventDefault();
        restoreFocus();
      },
    }}
  >
    {#if edit.action === "policy"}
      <p
        >{edit.change.mine
          ? m.published_comparison_enable_contributions()
          : m.published_comparison_contributions_help()}</p
      >
    {:else}
      <p>{m.authoring_delete_statement_confirm()}</p>
      <PrioritizationItemContent content={edit.content} />
    {/if}
    {#snippet footer(close: () => void)}
      <Button variant="neutral" disabled={busy} onclick={close}
        >{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        disabled={busy ||
          (edit?.action === "policy"
            ? !setup.canChangeParticipantStatements
            : !setup.canManageSeedItems)}
        onclick={() => {
          if (stage()) close();
        }}>{m.authoring_done()}</Button
      >
    {/snippet}
  </EditorDialog>
{/if}
