<script lang="ts">
  import type { PublishedComparisonSetup as Setup } from "#lib/api/published-comparison.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import { MAX_SEED_OPINIONS_PER_SUBMISSION } from "../../../../../shared/src/seedOpinions.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import {
    type ItemEdit,
    itemLabel,
    type PolicyEdit,
    projectItems,
    type UndoItem,
  } from "./published-prioritization-review.js";
  import PublishedSeedPanel from "./published-seed-panel.svelte";
  import PublishedSeedRow from "./published-seed-row.svelte";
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
  const wordingLocked = $derived(setup.isClosed || !setup.canManageSeedItems);
  const atLimit = $derived(
    items.length >= 2 * MAX_SEED_OPINIONS_PER_SUBMISSION,
  );
  let opener: HTMLElement | undefined;
  let addButton = $state<HTMLButtonElement | HTMLAnchorElement | null>(null);
  const headingId = $props.id();
  let edit = $state.raw<{
    id?: string;
    original?: string;
    content: string;
    opening: AuthoringContent["statements"];
  }>();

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
    else document.getElementById(headingId)?.focus();
  }
  function show({
    trigger,
    row,
  }: {
    trigger: EventTarget | null;
    row?: AuthoringContent["statements"][number];
  }) {
    if (disabled || wordingLocked) return;
    if (trigger instanceof HTMLElement) opener = trigger;
    const prior = row && staged.get(row.id);
    const original = prior ? prior.original : row && saved.get(row.id)?.content;
    edit = {
      original,
      id: row?.id,
      content: row?.content ?? "",
      opening: statements,
    };
  }

  function stage(next: ItemEdit) {
    if (busy || !setup.canManageSeedItems) return false;
    const { id, original, mine } = next;
    if (mine !== undefined && (setup.isClosed || saved.get(id)?.wordingRanked))
      return false;
    const previous = staged.get(id);
    if (mine === original) items = items.filter((row) => row.id !== id);
    else if (previous)
      items = items.map((row) => (row === previous ? next : row));
    else if (!atLimit) items = [...items, next];
    else return false;
    return true;
  }
</script>

<PublishedSeedPanel
  {headingId}
  title={m.authoring_seed_items()}
  description={m.authoring_item_help()}
  count={statements.length}
>
  <SettingRow
    title={m.conversation_settings_allow_opinions()}
    description={setup.participantStatements.supported
      ? m.published_comparison_contributions_help()
      : m.published_comparison_vote_only()}
    icon="plus"
    disabled={disabled ||
      !setup.participantStatements.supported ||
      !setup.canChangeParticipantStatements}
    bind:checked={
      () => enabled,
      (mine: boolean) => {
        if (
          disabled ||
          !setup.participantStatements.supported ||
          !setup.canChangeParticipantStatements
        )
          return;
        const original =
          policy?.original ?? setup.participantStatements.enabled;
        policy = mine === original ? undefined : { original, mine };
      }
    }
  />
  {#if setup.isClosed}
    <p role="status">{m.authoring_closed_content()}</p>
  {/if}
  <ol
    class="
      grid gap-3
      empty:hidden
    "
    aria-labelledby={headingId}
  >
    {#each statements as row (row.id)}
      {@const ranked = saved.get(row.id)?.wordingRanked === true}
      {@const change = staged.get(row.id)}
      {@const blocked = disabled || (atLimit && !change)}
      <li>
        <PublishedSeedRow
          {busy}
          editDisabled={blocked || wordingLocked || ranked}
          removeDisabled={blocked}
          reason={ranked ? m.published_comparison_wording_ranked() : undefined}
          onedit={setup.canManageSeedItems
            ? (event: MouseEvent) => {
                show({ row, trigger: event.currentTarget });
              }
            : undefined}
          onremove={setup.canManageSeedItems
            ? () => {
                if (blocked) return;
                stage({
                  id: row.id,
                  original: change ? change.original : row.content,
                  mine: undefined,
                });
                document
                  .getElementById(headingId)
                  ?.focus({ preventScroll: true });
              }
            : undefined}
          onundo={change
            ? () => {
                undo(change);
              }
            : undefined}
        >
          <PrioritizationItemContent content={row.content} />
        </PublishedSeedRow>
      </li>
    {/each}
  </ol>
  {#each items as item (item.id)}
    {#if item.mine === undefined || (item.original !== undefined && !saved.has(item.id))}
      <PublishedSeedRow
        {busy}
        reason={itemLabel(item)}
        onundo={() => {
          undo(item);
        }}
      >
        <PrioritizationItemContent content={item.mine ?? item.original ?? ""} />
      </PublishedSeedRow>
    {/if}
  {/each}
  {#if setup.canManageSeedItems}
    <Button
      bind:ref={addButton}
      class="justify-self-start"
      variant="quiet"
      size="control"
      disabled={disabled || wordingLocked || atLimit}
      aria-haspopup="dialog"
      onclick={(event: MouseEvent) => {
        show({ trigger: event.currentTarget });
      }}><Icon name="plus" />{m.authoring_add_statement()}</Button
    >
  {/if}
</PublishedSeedPanel>

{#if edit}
  <SeedStatementEditor
    statements={edit.opening}
    initialId={edit.id}
    initialValue={edit.content}
    prioritizing
    readOnly={wordingLocked ||
      (!!edit.id && saved.get(edit.id)?.wordingRanked === true)}
    pending={busy}
    canAdd={!atLimit}
    {dir}
    onsave={({ content }: { content: string }) =>
      !!edit &&
      stage({
        id: edit.id ?? generateRandomSlugId(6),
        original: edit.original,
        mine: content,
      })}
    onclose={() => {
      edit = undefined;
    }}
    returnFocus={restoreFocus}
  />
{/if}
