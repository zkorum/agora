<script lang="ts">
  import { tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { gatheringAnswerLimits } from "$logic/agora/gathering-format.js";
  import type {
    LinkedContributionReviewChange,
    LinkedStatementRow,
  } from "$logic/agora/linked-conversation.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import {
    formatAmount,
    formatCharacterCount,
  } from "$logic/shared/format-amount.js";
  import LinkedContributionRows from "$ui/agora/linked-contribution-rows.svelte";
  import LinkedStatementOrigin from "$ui/agora/linked-statement-origin.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import { createGatheringAnswerParser } from "../../../../../shared/src/gathering.js";
  import { MAX_SEED_GATHERING_RESPONSES_PER_CREATION } from "../../../../../shared/src/gatheringLimits.js";
  import { MAX_SEED_OPINIONS_PER_SUBMISSION } from "../../../../../shared/src/seedOpinions.js";
  import { countUnicodeCodePoints } from "../../../../../shared/src/shared.js";
  import type { Answers, AuthoringContent } from "./conversation-authoring.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import EditorDialog from "./editor-dialog.svelte";
  import SeedStatementEditor from "./seed-statement-editor.svelte";
  import StatementActionDialog from "./statement-action-dialog.svelte";

  let {
    content,
    participation,
    comparisonSubmissionsLocked = false,
    reorderable = false,
    createStatementId = () => crypto.randomUUID(),
    linkedSourceId,
    linkedItems,
    preparingMappingStatements,
    pending,
    status,
    dir,
    onchange,
    onparticipation,
    oneditingchange,
  }: {
    content: AuthoringContent;
    participation: ParticipationSettings;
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
    pending: boolean;
    status: "draft" | "open" | "closed";
    dir: "ltr" | "rtl";
    onchange: (next: AuthoringContent) => boolean;
    onparticipation: (next: ParticipationSettings) => boolean;
    oneditingchange?: (editing: boolean) => void;
  } = $props();
  const gathering = $derived(participation.kind === "gathering");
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
  type SeedRow =
    (typeof statements)[number] | AuthoringContent["responses"][number];
  const rows = $derived<readonly SeedRow[]>(
    gathering ? content.responses : statements,
  );
  const activityRows = $derived(
    gathering ? content.responses : manualStatements,
  );
  // Keep successful additions visible without expanding every older page.
  const addedRowIds = new SvelteSet<string>();
  function isNewRow(row: SeedRow) {
    return addedRowIds.has("originalId" in row ? row.originalId : row.id);
  }
  const count = $derived(rows.length);
  const qv = $derived(
    participation.kind === "prioritizing" && participation.method === "qv",
  );
  const max = $derived(
    status !== "draft" && !qv
      ? Infinity
      : gathering
        ? MAX_SEED_GATHERING_RESPONSES_PER_CREATION
        : MAX_SEED_OPINIONS_PER_SUBMISSION,
  );
  const canAdd = $derived(
    (prioritizing ? content.statements.length : count) < max,
  );
  const readOnly = $derived(status === "closed" && (gathering || qv));
  const linked = $derived(linkedSourceId !== undefined);
  const hasLinkedRows = $derived(
    status === "draft" && !gathering && linkedStatements.length > 0,
  );
  const showManualHeading = $derived(
    (hasLinkedRows || preparingMappingStatements) &&
      manualStatements.length > 0,
  );
  const deleteAllowed = $derived(
    !qv || status === "draft" || (status !== "closed" && (linked || count > 1)),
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
  let initialStatement = $state("");
  let deleting = $state.raw<{
    id: string;
    text: string;
    content: string;
    opener: HTMLElement;
    neighbor: HTMLElement | undefined;
  }>();
  let addButton = $state.raw<HTMLElement | null>(null);
  let responsePolicy = $state.raw<HTMLButtonElement | null>(null);
  let moveNotice = $state("");
  let values = $state<Record<string, string>>({});
  let openingAnswers = $state.raw<Record<string, string>>({});
  const id = $props.id();
  let opener: HTMLElement | undefined;
  function restoreEditorFocus(preferred: HTMLElement | undefined) {
    // Saving the final allowed seed disables Add.
    // Keep keyboard focus in the list, on the newly added row in that case.
    const target =
      [preferred, addButton].find(
        (button) => button?.isConnected && !button.matches(":disabled"),
      ) ??
      (rows.length
        ? (document.getElementById(`${id}-edit-${rows[rows.length - 1].id}`) ??
          document.getElementById(`${id}-edit-${rows[0].id}`))
        : responsePolicy);
    target?.focus({ preventScroll: true });
  }
  function edit({ row, event }: { row?: SeedRow; event: MouseEvent }) {
    opener =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : undefined;
    failed = false;
    selected = row?.id;
    initialStatement = row && "content" in row ? row.content : "";
    const answers = row && "answers" in row ? row.answers : [];
    openingAnswers = Object.fromEntries(
      answers.map((a) => [a.fieldId, a.value]),
    );
    values = { ...openingAnswers };
    oneditingchange?.(true);
    editing = true;
  }
  const parseAnswers = $derived(createGatheringAnswerParser(content.format));
  const answers = $derived.by(() => {
    if (!editing || !gathering || readOnly) return undefined;
    try {
      return parseAnswers(
        content.format.map((f) => ({
          fieldId: f.fieldId,
          value: values[f.fieldId] ?? "",
        })),
      );
    } catch {
      return undefined;
    }
  });
  const valid = $derived(!!answers && answers.some((a) => a.value.trim()));
  function replaceAnswers(next: Answers) {
    const row = { id: selected ?? crypto.randomUUID(), answers: next };
    const saved = commitContent({
      ...content,
      responses: selected
        ? content.responses.map((r) => (r.id === selected ? row : r))
        : [...content.responses, row],
    });
    if (saved && selected === undefined) addedRowIds.add(row.id);
    return saved;
  }
  function saveResponse() {
    return (
      !pending &&
      !readOnly &&
      valid &&
      (selected !== undefined || count < max) &&
      answers !== undefined &&
      replaceAnswers(answers)
    );
  }
  function save(event: SubmitEvent) {
    event.preventDefault();
    if (saveResponse()) editing = false;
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
    if ("answers" in row) {
      const saved = commitContent({
        ...content,
        responses: content.responses.filter((r) => r.id !== row.id),
      });
      if (saved) {
        addedRowIds.delete(row.id);
        await tick();
        restoreEditorFocus(neighbor);
      }
    } else {
      oneditingchange?.(true);
      deleting = {
        id: row.id,
        text,
        content: row.content,
        opener,
        neighbor,
      };
    }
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
    if (gathering) return m.authoring_responses();
    const label =
      participation.kind === "polis"
        ? m.authoring_seed_opinions()
        : m.authoring_seed_items();
    return `${label} (${formatAmount(count)})`;
  });
  const panelDescription = $derived.by(() => {
    if (participation.kind === "polis") return m.authoring_seed_help();
    if (participation.kind === "prioritizing") return m.authoring_item_help();
    if (status === "closed") return m.moderation_submissions_closed();
    if (!participation.allowNewResponses)
      return m.gathering_moderation_submissions_off();
    if (
      participation.gatheringMode === "new" &&
      status === "draft" &&
      count === 0
    )
      return m.authoring_gathering_responses_help();
    return undefined;
  });
  function plainRowText(row: SeedRow): string {
    if ("content" in row) return row.content;
    const byField = new Map(
      row.answers.map((answer) => [answer.fieldId, answer.value]),
    );
    return (
      content.format
        .map((field) => byField.get(field.fieldId))
        .filter(Boolean)
        .join(" · ") ||
      row.answers
        .map((answer) => answer.value)
        .filter(Boolean)
        .join(" · ") ||
      m.authoring_edit_response()
    );
  }
  const dialogTitle = $derived(
    selected ? m.authoring_edit_response() : m.authoring_add_response(),
  );
</script>

<Panel title={panelTitle} description={panelDescription} appearance="activity">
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
    {:else if participation.kind === "gathering"}
      <SettingRow
        bind:ref={responsePolicy}
        title={m.conversation_settings_allow_responses()}
        description={m.conversation_settings_participant_submissions_help()}
        icon="message"
        disabled={pending}
        bind:checked={
          () => participation.allowNewResponses,
          (checked: boolean) => {
            if (!pending)
              commitParticipation({
                ...participation,
                allowNewResponses: checked,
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
    {#if hasLinkedRows || preparingMappingStatements}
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
          {@const richContent =
            prioritizing && "content" in row ? row.content : undefined}
          {@const text =
            richContent === undefined
              ? plainRowText(row)
              : prioritizationItemText(richContent)}
          {@const wording = "wording" in row ? row.wording : undefined}
          {@const seedIndex =
            reorderable && !fromLink && "originalId" in row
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
              <!-- This non-interactive document names the edit button without
                   also being read as separate paragraphs. -->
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
          {#if seedIndex >= 0 && "originalId" in row}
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
        {@render rowList(linkedStatements, true)}
      {/key}
    {/if}
    {#if showManualHeading}
      <h3
        id={`${id}-manual`}
        class="
          border-t border-sky-lighter pt-3 text-sm font-semibold text-ink-light
        "
      >
        {m.linked_seed_added_manually()}
      </h3>
    {/if}
    {#if activityRows.length}
      {@render rowList(activityRows, false)}
    {/if}
    {#if reorderable}<p class="sr-only" role="status">{moveNotice}</p>{/if}
    {#if !readOnly}
      <div class="flex flex-wrap items-center gap-2">
        <Button
          bind:ref={addButton}
          variant={gathering ? "quiet" : "neutral"}
          size="control"
          disabled={pending || !canAdd}
          onclick={(event: MouseEvent) => {
            edit({ event });
          }}
          ><Icon name="plus" />{gathering
            ? m.authoring_add_response()
            : m.authoring_add_statement()}</Button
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
        !gathering &&
        !pending &&
        deleteAllowed &&
        row?.content === target.content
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
{#if !gathering}
  {#if editing}
    <SeedStatementEditor
      {statements}
      initialId={selected}
      initialValue={initialStatement}
      wording={selected
        ? statements.find((row) => row.id === selected)?.wording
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
{:else}
  <EditorDialog
    dirty={!readOnly &&
      content.format.some(
        ({ fieldId }) =>
          (values[fieldId] ?? "") !== (openingAnswers[fieldId] ?? ""),
      )}
    busy={pending}
    saveOnExit={{
      save: saveResponse,
      disabled: readOnly || !valid || (!selected && count >= max),
    }}
    bind:open={editing}
    {dir}
    title={readOnly ? panelTitle : dialogTitle}
    description={readOnly ? m.authoring_closed_content() : dialogTitle}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onCloseAutoFocus: (event: Event) => {
        oneditingchange?.(false);
        event.preventDefault();
        restoreEditorFocus(opener);
      },
    }}
  >
    <form {id} class="grid gap-3" onsubmit={save}>
      {#if failed}<p role="alert">{m.authoring_action_failed()}</p>{/if}
      {#each content.format as field (field.fieldId)}
        <Field
          label={field.label}
          multiline={field.characterLimit > gatheringAnswerLimits.short}
          readonly={readOnly || pending}
          bind:value={
            () => values[field.fieldId] ?? "",
            (value: string) => (values[field.fieldId] = value)
          }
          hint={formatCharacterCount({
            count: countUnicodeCodePoints(values[field.fieldId] ?? ""),
            limit: field.characterLimit,
          })}
          inputProps={{ required: field.required }}
          textareaProps={{ required: field.required }}
        />
      {/each}
    </form>
    {#snippet footer(requestClose)}
      {#if readOnly}<Button
          variant="solid"
          disabled={pending}
          onclick={requestClose}>{m.authoring_done()}</Button
        >
      {:else}<Button variant="neutral" disabled={pending} onclick={requestClose}
          >{m.project_create_cancel()}</Button
        >
        <Button
          variant="solid"
          type="submit"
          form={id}
          disabled={pending || !valid}>{m.authoring_done()}</Button
        >{/if}
    {/snippet}
  </EditorDialog>
{/if}
