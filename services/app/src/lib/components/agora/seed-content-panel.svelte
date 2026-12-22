<script lang="ts">
  import { tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import type {
    LinkedContributionReviewChange,
    LinkedStatementRow,
  } from "$logic/agora/linked-conversation.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import LinkedContributionRows from "$ui/agora/linked-contribution-rows.svelte";
  import LinkedStatementOrigin from "$ui/agora/linked-statement-origin.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import { MAX_SEED_OPINIONS_PER_SUBMISSION } from "../../../../../shared/src/seedOpinions.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import SeedStatementEditor from "./seed-statement-editor.svelte";
  import StatementActionDialog from "./statement-action-dialog.svelte";
  import StatementGroup from "./statement-group.svelte";
  import StatementGroupActions from "./statement-group-actions.svelte";

  let {
    content,
    participation,
    comparisonSubmissionsLocked = false,
    reorderable = false,
    createStatementId = () => crypto.randomUUID(),
    linkedSourceId,
    linkedItems,
    onremovealllinked,
    onchangeSelection,
    onremovemanual,
    preparingMappingStatements,
    pending,
    status,
    dir,
    onchange,
    onparticipation,
    oneditingchange,
  }: {
    content: AuthoringContent;
    participation: Exclude<ParticipationSettings, { kind: "gathering" }>;
    comparisonSubmissionsLocked?: boolean;
    reorderable?: boolean;
    createStatementId?: () => string;
    linkedSourceId: string | undefined;
    preparingMappingStatements: boolean;
    linkedItems?: {
      sourceId: string;
      rows: readonly LinkedStatementRow[];
      onchange: (row: LinkedContributionReviewChange) => boolean;
    };
    onremovealllinked?: () => void;
    onchangeSelection?: () => void;
    onremovemanual?: (ids: string[]) => void;
    pending: boolean;
    status: "draft" | "open" | "closed";
    dir: "ltr" | "rtl";
    onchange: (next: AuthoringContent) => boolean;
    onparticipation: (next: ParticipationSettings) => boolean;
    oneditingchange?: (editing: boolean) => void;
  } = $props();
  const prioritizing = $derived(participation.kind === "prioritizing");
  function linkedStatement(row: LinkedStatementRow) {
    return {
      id: `linked:${linkedItems?.sourceId}:${row.id}`,
      originalId: row.id,
      content: row.content,
      wording: {
        originalContent: row.originalContent,
        latestContent: row.latestContent,
      },
    };
  }
  const linkedStatements = $derived(
    linkedItems?.rows.map(linkedStatement) ?? [],
  );
  const manualStatements = $derived(
    content.statements.map((row) => ({
      id: `manual:${row.id}`,
      originalId: row.id,
      content: row.content,
      wording: undefined,
    })),
  );
  const statements = $derived([...linkedStatements, ...manualStatements]);
  type SeedRow = (typeof statements)[number];
  const addedRowIds = new SvelteSet<string>();
  function isNewRow(row: SeedRow) {
    return addedRowIds.has(row.originalId);
  }
  const count = $derived(statements.length);
  const qv = $derived(
    participation.kind === "prioritizing" && participation.method === "qv",
  );
  const max = $derived(
    status !== "draft" && !qv ? Infinity : MAX_SEED_OPINIONS_PER_SUBMISSION,
  );
  const canAdd = $derived(
    (prioritizing ? content.statements.length : count) < max,
  );
  const readOnly = $derived(status === "closed" && qv);
  const linked = $derived(linkedSourceId !== undefined);
  const hasLinkedRows = $derived(
    status === "draft" && linkedStatements.length > 0,
  );
  const showManualHeading = $derived(
    (hasLinkedRows || preparingMappingStatements) &&
      manualStatements.length > 0,
  );
  const deleteAllowed = $derived(
    !readOnly && (!qv || status === "draft" || linked || count > 1),
  );
  const manualMenu = $derived(
    status === "draft" &&
      !showManualHeading &&
      manualStatements.length > 0 &&
      !!onremovemanual,
  );
  let failed = $state(false);
  function commitContent(next: AuthoringContent) {
    const saved = onchange(next);
    failed = !saved;
    return saved;
  }
  function commitParticipation(next: ParticipationSettings) {
    failed = !onparticipation(next);
    return !failed;
  }
  let editing = $state(false);
  let selected = $state<string>();
  const selectedWording = $derived(
    statements.find((row) => row.id === selected)?.wording,
  );
  let initialStatement = $state("");
  let deleting = $state.raw<{
    id: string;
    text: string;
    content: string;
    opener: HTMLElement;
    neighbor: HTMLElement | undefined;
  }>();
  let addButton = $state.raw<HTMLElement | null>(null);
  let moveNotice = $state("");
  const id = $props.id();
  let opener: HTMLElement | undefined;
  function restoreEditorFocus(preferred: HTMLElement | undefined) {
    const target =
      [preferred, addButton].find(
        (button) => button?.isConnected && !button.matches(":disabled"),
      ) ??
      (statements.length
        ? (document.getElementById(
            `${id}-edit-${statements[statements.length - 1].id}`,
          ) ?? document.getElementById(`${id}-edit-${statements[0].id}`))
        : undefined);
    target?.focus({ preventScroll: true });
  }
  function edit({ row, event }: { row?: SeedRow; event: MouseEvent }) {
    opener =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : undefined;
    failed = false;
    selected = row?.id;
    initialStatement = row?.content ?? "";
    oneditingchange?.(true);
    editing = true;
  }
  async function removeAll(fromLink: boolean) {
    if (pending || !deleteAllowed) return;
    if (fromLink) onremovealllinked?.();
    else onremovemanual?.(manualStatements.map((row) => row.originalId));
    await tick();
    restoreEditorFocus(undefined);
  }
  async function requestDelete({
    row,
    text,
    event,
  }: {
    row: SeedRow;
    text: string;
    event: MouseEvent;
  }) {
    if (
      pending ||
      !deleteAllowed ||
      !(event.currentTarget instanceof HTMLElement)
    )
      return;
    const opener = event.currentTarget;
    const li = opener.closest("li");
    const sibling = li?.nextElementSibling ?? li?.previousElementSibling;
    const neighbor = sibling instanceof HTMLElement ? sibling : undefined;
    if (status !== "draft" || (row.wording && onremovealllinked)) {
      failed = !removeStatement(row);
    } else if (!row.wording && onremovemanual) {
      failed = false;
      onremovemanual([row.originalId]);
    } else {
      oneditingchange?.(true);
      deleting = {
        id: row.id,
        text,
        content: row.content,
        opener,
        neighbor,
      };
      return;
    }
    await tick();
    restoreEditorFocus(neighbor);
  }
  function saveStatement({
    id,
    content: value,
    originalContent,
  }: {
    id: string | undefined;
    content: string;
    originalContent?: string;
  }) {
    if (pending || readOnly) return false;
    if (id === undefined) {
      if (!canAdd) return false;
      const row = { id: createStatementId(), content: value };
      const saved = onchange({
        ...content,
        statements: [...content.statements, row],
      });
      if (saved) addedRowIds.add(row.id);
      return saved;
    }
    const row = statements.find((item) => item.id === id);
    if (!row) return false;
    if (
      row.content === value &&
      row.wording?.originalContent === originalContent
    )
      return true;
    return row.wording
      ? !!linkedItems?.onchange({
          id: row.originalId,
          content: value,
          originalContent,
          accepted: true,
        })
      : onchange({
          ...content,
          statements: content.statements.map((item) =>
            item.id === row.originalId ? { ...item, content: value } : item,
          ),
        });
  }
  function removeStatement(row: (typeof statements)[number]) {
    const saved = row.wording
      ? !!linkedItems?.onchange({
          id: row.originalId,
          accepted: false,
        })
      : onchange({
          ...content,
          statements: content.statements.filter(
            (item) => item.id !== row.originalId,
          ),
        });
    if (saved && !row.wording) addedRowIds.delete(row.originalId);
    return saved;
  }
  async function moveStatement({
    rowId,
    text,
    offset,
  }: {
    rowId: string;
    text: string;
    offset: -1 | 1;
  }) {
    if (!reorderable || pending || readOnly) return;
    const index = content.statements.findIndex((item) => item.id === rowId);
    const position = index + offset;
    if (index < 0 || position < 0 || position >= content.statements.length)
      return;
    const next = [...content.statements];
    [next[index], next[position]] = [next[position], next[index]];
    if (!commitContent({ ...content, statements: next })) return;
    // Keep the focused row visible if moved over the edge of a paginated list.
    addedRowIds.add(rowId);
    moveNotice = m.project_order_moved({
      title: text,
      position: formatAmount(position + 1),
    });
    await tick();
    const repeat = position + offset >= 0 && position + offset < next.length;
    const direction = (repeat ? offset : -offset) < 0 ? "up" : "down";
    document.getElementById(`${id}-move-${direction}-${rowId}`)?.focus();
  }
  const panelTitle = $derived.by(() => {
    const label =
      participation.kind === "polis"
        ? m.authoring_seed_opinions()
        : m.authoring_seed_items();
    return `${label} (${formatAmount(count)})`;
  });
  const panelDescription = $derived(
    participation.kind === "polis"
      ? m.authoring_seed_help()
      : m.authoring_item_help(),
  );
</script>

{#snippet manualActions()}
  <StatementGroupActions
    name={panelTitle}
    disabled={pending}
    onremoveall={() => void removeAll(false)}
  />
{/snippet}

<Panel
  title={panelTitle}
  description={panelDescription}
  appearance="activity"
  actions={manualMenu ? manualActions : undefined}
>
  <div class="grid gap-3">
    {#if failed && !editing && !deleting}<p role="alert">
        {m.authoring_action_failed()}
      </p>{/if}
    {#if participation.kind === "polis"}
      <SettingRow
        title={m.conversation_settings_allow_opinions()}
        description={m.conversation_settings_participant_submissions_help()}
        icon="message"
        disabled={pending}
        bind:checked={
          () => participation.allowNewOpinions,
          (checked: boolean) => {
            if (!pending)
              commitParticipation({
                ...participation,
                allowNewOpinions: checked,
              });
          }
        }
      />
    {:else if participation.method === "qv"}
      <SettingRow
        title={m.authoring_opposition()}
        description={m.authoring_qv_help()}
        icon="qv"
        disabled={pending || status !== "draft"}
        bind:checked={
          () => participation.allowOpposition,
          (checked: boolean) => {
            if (!pending && status === "draft")
              commitParticipation({
                ...participation,
                allowOpposition: checked,
              });
          }
        }
      />
    {:else}
      <SettingRow
        title={m.conversation_settings_allow_opinions()}
        description={linked
          ? m.published_comparison_vote_only()
          : m.conversation_settings_participant_submissions_help()}
        icon="plus"
        disabled={pending || comparisonSubmissionsLocked}
        bind:checked={
          () => participation.allowParticipantStatements,
          (checked: boolean) => {
            if (!pending && !comparisonSubmissionsLocked)
              commitParticipation({
                ...participation,
                allowParticipantStatements: checked,
              });
          }
        }
      />
    {/if}
    {#if (hasLinkedRows && !onremovealllinked) || preparingMappingStatements}
      <h3 id={`${id}-linked`}><LinkedStatementOrigin /></h3>
    {/if}
    {#if preparingMappingStatements}
      <p
        role="status"
        class="
          flex items-center gap-3 rounded-xl border border-primary-lighter
          bg-primary-lightest px-4 py-3 text-sm font-semibold text-primary-dark
        "
      >
        <Spinner size={20} />
        {m.linked_mapping_generation_preparing()}
      </p>
    {/if}
    {#snippet rowList(listRows: readonly SeedRow[], fromLink: boolean)}
      <LinkedContributionRows
        rows={listRows}
        keepVisible={!fromLink && addedRowIds.size ? isNewRow : undefined}
        labelledby={fromLink
          ? `${id}-linked`
          : showManualHeading
            ? `${id}-manual`
            : undefined}
        class="grid gap-3"
        horizontalWhenWide={!fromLink}
        rowClass="rounded-xl border border-sky-lighter bg-sky-white px-3 py-2"
      >
        {#snippet children(row: SeedRow, index: number)}
          {@const richContent = prioritizing ? row.content : undefined}
          {@const text =
            richContent === undefined
              ? row.content
              : prioritizationItemText(richContent)}
          {@const wording = row.wording}
          {@const seedIndex =
            reorderable && !fromLink
              ? content.statements.findIndex(
                  (item) => item.id === row.originalId,
                )
              : -1}
          {@const richLabelId =
            richContent === undefined
              ? undefined
              : `${id}-${fromLink ? "linked" : "manual"}-rich-${index}`}
          {@const changeNotice =
            wording?.originalContent !== undefined &&
            wording.originalContent !== wording.latestContent
              ? m.linked_source_changed()
              : undefined}
          {#snippet rowLabel()}
            {#if wording}<span class="sr-only"
                >{m.linked_statement_origin()}:
              </span>{/if}
            {#if richContent !== undefined}
              <div dir="auto">
                <PrioritizationItemContent content={richContent} />
              </div>
            {:else}
              <bdi>{text}</bdi>
            {/if}
            {#if changeNotice}
              <span class="mt-1 block text-sm font-normal text-ink-light"
                >{changeNotice}</span
              >
            {/if}
          {/snippet}
          <div class="grid min-w-0 flex-1 wrap-anywhere">
            <Button
              id={`${id}-edit-${row.id}`}
              variant="unstyled"
              disabled={pending}
              class="
                col-start-1 row-start-1 cursor-pointer rounded-lg px-1 py-3
                text-start
                focus-visible:outline-2 focus-visible:outline-offset-2
                focus-visible:outline-primary-base
                disabled:pointer-events-none
              "
              aria-labelledby={richLabelId}
              aria-haspopup="dialog"
              onclick={(event: MouseEvent) => {
                edit({ row, event });
              }}
            >
              {#if richContent === undefined}{@render rowLabel()}{/if}
            </Button>
            {#if richContent !== undefined}
              <div
                id={richLabelId}
                aria-hidden="true"
                class="
                  pointer-events-none relative col-start-1 row-start-1 min-w-0
                  px-1 py-3 text-start
                "
              >
                {@render rowLabel()}
              </div>
            {/if}
          </div>
          {#if seedIndex >= 0}
            <div class="flex items-center gap-1">
              <Button
                id={`${id}-move-up-${row.originalId}`}
                variant="quiet"
                size="icon"
                disabled={pending || seedIndex === 0}
                aria-label={m.authoring_move_statement_up({ name: text })}
                onclick={() =>
                  void moveStatement({
                    rowId: row.originalId,
                    text,
                    offset: -1,
                  })}
                ><span class="icon-[lucide--arrow-up]" aria-hidden="true"
                ></span></Button
              >
              <Button
                id={`${id}-move-down-${row.originalId}`}
                variant="quiet"
                size="icon"
                disabled={pending ||
                  seedIndex === content.statements.length - 1}
                aria-label={m.authoring_move_statement_down({ name: text })}
                onclick={() =>
                  void moveStatement({
                    rowId: row.originalId,
                    text,
                    offset: 1,
                  })}
                ><span class="icon-[lucide--arrow-down]" aria-hidden="true"
                ></span></Button
              >
            </div>
          {/if}
          {#if deleteAllowed}<Button
              disabled={pending}
              variant="quiet"
              size="icon"
              class="justify-self-end"
              aria-label={m.selector_remove_selection({ name: text })}
              onclick={(event: MouseEvent) => {
                void requestDelete({ row, text, event });
              }}
              ><span class="icon-[lucide--trash-2]" aria-hidden="true"
              ></span></Button
            >{/if}
        {/snippet}
      </LinkedContributionRows>
    {/snippet}
    {#if hasLinkedRows && !preparingMappingStatements}
      {#key linkedItems?.sourceId}
        {#if onremovealllinked}
          <StatementGroup
            linked
            count={linkedStatements.length}
            disabled={pending}
            headingId={`${id}-linked`}
            {onchangeSelection}
            onremoveall={() => void removeAll(true)}
          >
            {@render rowList(linkedStatements, true)}
          </StatementGroup>
        {:else}
          {@render rowList(linkedStatements, true)}
        {/if}
      {/key}
    {/if}
    {#if showManualHeading && onremovemanual}
      <StatementGroup
        linked={false}
        count={manualStatements.length}
        disabled={pending}
        headingId={`${id}-manual`}
        onremoveall={() => void removeAll(false)}
      >
        {@render rowList(manualStatements, false)}
      </StatementGroup>
    {:else if manualStatements.length}
      {#if showManualHeading}
        <h3
          id={`${id}-manual`}
          class="
            border-t border-sky-lighter pt-3 text-sm font-semibold
            text-ink-light
          "
        >
          {m.linked_seed_added_manually()}
        </h3>
      {/if}
      {@render rowList(manualStatements, false)}
    {/if}
    {#if reorderable}<p class="sr-only" role="status">{moveNotice}</p>{/if}
    {#if !readOnly}
      <div class="flex flex-wrap items-center gap-2">
        <Button
          bind:ref={addButton}
          variant="neutral"
          size="control"
          disabled={pending || !canAdd}
          onclick={(event: MouseEvent) => {
            edit({ event });
          }}><Icon name="plus" />{m.authoring_add_statement()}</Button
        >
      </div>
    {/if}
  </div>
</Panel>
{#if deleting}
  {@const target = deleting}
  {@const row = statements.find((item) => item.id === target.id)}
  <StatementActionDialog
    {dir}
    text={target.text}
    action={{
      kind: "delete",
      linked: !!row?.wording,
      onconfirm:
        !pending && deleteAllowed && row?.content === target.content
          ? () => removeStatement(row)
          : undefined,
    }}
    onclose={() => {
      deleting = undefined;
      oneditingchange?.(false);
    }}
    returnFocus={() => {
      restoreEditorFocus(
        target.opener.isConnected ? target.opener : target.neighbor,
      );
    }}
  />
{/if}
{#if editing}
  <SeedStatementEditor
    {statements}
    initialId={selected}
    initialValue={initialStatement}
    wording={selectedWording?.originalContent !== undefined
      ? selectedWording
      : undefined}
    {prioritizing}
    {readOnly}
    {pending}
    {canAdd}
    {dir}
    onsave={saveStatement}
    onclose={() => {
      editing = false;
      oneditingchange?.(false);
    }}
    returnFocus={() => {
      restoreEditorFocus(opener);
    }}
  />
{/if}
