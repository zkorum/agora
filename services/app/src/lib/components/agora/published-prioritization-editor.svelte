<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { refreshActivityReports } from "#lib/api/activity-report-cache.js";
  import { refreshDraftOverview } from "#lib/api/draft-cache.js";
  import { projectConversationOrderKey } from "#lib/api/project-management-cache.js";
  import { publishedComparisonSetupKey } from "#lib/api/published-comparison.js";
  import { publishedQvSetupKey } from "#lib/api/published-qv.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
  import type { PublishedReview } from "$logic/agora/published-activity-review.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import {
    MAX_LENGTH_CONVERSATION_BODY,
    MAX_LENGTH_CONVERSATION_TITLE,
  } from "../../../../../shared/src/shared.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import EditorDialog from "./editor-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityPreview from "./published-activity-preview.svelte";
  import PublishedComparisonEditor from "./published-comparison-editor.svelte";
  import {
    type DetailEdit,
    detailsLocked,
    type PrioritizationSetup,
    reviewPrioritizationSetup,
    stageDetail,
    type UndoTarget,
  } from "./published-prioritization-review.js";
  import PublishedQvItems from "./published-qv-items.svelte";
  import type { PrioritizationItemEditor } from "./published-setup-preview.js";

  let {
    setup,
    userId,
    conversationSlugId,
    stale,
    readFresh,
  }: {
    setup: PrioritizationSetup;
    userId: string;
    conversationSlugId: string;
    stale: boolean;
    readFresh: () => Promise<PrioritizationSetup | undefined>;
  } = $props();
  const session = getProjectManagementSession();
  const visit = getActivityPreviewVisit();
  const cache = useQueryClient();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const active = () => mounted && session.userId === userId && !!session.client;
  const method = $derived("kind" in setup ? "comparisons" : "qv");
  const locked = $derived(detailsLocked(setup));
  const disabled = $derived(!active() || visit.publishedBusy);
  let title = $state.raw<DetailEdit>();
  let body = $state.raw<DetailEdit>();
  const name = $derived(title?.mine ?? setup.conversationTitle);
  const description = $derived(body?.mine ?? setup.conversationBody ?? "");
  let opening = $state.raw<{ title: string; body: string }>();
  let nextTitle = $state("");
  let nextBody = $state("");
  const bodyStatus = $derived(getProjectBodyStatus(nextBody));
  const invalid = $derived(
    !nextTitle.trim() ||
      nextTitle.trim().length > MAX_LENGTH_CONVERSATION_TITLE ||
      !!bodyStatus.failure,
  );
  let editor = $state<PrioritizationItemEditor>();
  const items = $derived(editor?.proposal());
  const dirty = $derived(
    !!title ||
      !!body ||
      !!items?.policy ||
      !!items?.plan.items.length ||
      !!items?.plan.order,
  );
  const editing = $derived(!!opening || !editor || editor.editing());
  const local = $derived(
    items && dirty
      ? reviewPrioritizationSetup({ setup, ...items, title, body, undo })
      : undefined,
  );

  export function previewContent() {
    if (active()) return { title: name, description };
  }
  function show() {
    if (disabled || locked || stale) return;
    opening = { title: name, body: description };
    nextTitle = name;
    nextBody = description;
  }
  function done() {
    if (!opening || disabled || locked || invalid) return;
    if (nextTitle !== opening.title)
      title = stageDetail({
        original: title?.original ?? opening.title,
        mine: nextTitle.trim(),
      });
    if (nextBody !== opening.body)
      body = stageDetail({
        original: body?.original ?? getProjectBodyStatus(opening.body).html,
        mine: bodyStatus.html,
      });
    opening = undefined;
  }
  function undo(target: UndoTarget) {
    if (!active()) return;
    if (target === "title") title = undefined;
    else if (target === "body") body = undefined;
    else items?.undo(target);
  }
  function discard() {
    title = undefined;
    body = undefined;
    opening = undefined;
    editor?.discardPreview();
  }

  // Details, statements, order and admission must all see the same primary
  // snapshot. An item-only participation lock does not lock the details.
  async function review(): Promise<PublishedReview> {
    if (!active() || !items) throw new SessionChangedError();
    const snapshot = { ...items, title, body, undo };
    const project = setup.projectManagementSlugId;
    const current = await readFresh();
    if (
      !active() ||
      current?.projectManagementSlugId !== project ||
      ("kind" in current
        ? method !== "comparisons"
        : method !== "qv" || current.conversationSlugId !== conversationSlugId)
    )
      return {
        kind: "blocked",
        message: m.participant_conversation_not_found(),
      };
    return reviewPrioritizationSetup({ setup: current, ...snapshot });
  }
  async function saved() {
    if (!active()) return;
    const projectManagementSlugId = setup.projectManagementSlugId;
    refreshDraftOverview({ cache, userId, projectManagementSlugId });
    void refreshActivityReports({
      cache,
      conversationSlugId,
      method,
      mode: "invalidate",
    });
    void cache.invalidateQueries({
      queryKey: [projectConversationOrderKey, userId, projectManagementSlugId],
    });
    void cache.invalidateQueries({
      queryKey: ["conversation-page", conversationSlugId],
    });
    void cache.invalidateQueries({ queryKey: ["participant-project-page"] });
    void cache.invalidateQueries({
      predicate: ({ queryKey }) =>
        queryKey[0] === "branded-conversation-page" &&
        queryKey[2] === conversationSlugId,
    });
    const queryKey = [
      method === "qv" ? publishedQvSetupKey : publishedComparisonSetupKey,
      userId,
      conversationSlugId,
    ];
    await cache.cancelQueries({ queryKey });
    await cache.invalidateQueries({ queryKey, refetchType: "none" });
    if (active() && !(await readFresh())) throw new SessionChangedError();
  }
  onDestroy(
    visit.registerPublished({
      section: "setup",
      method: () => method,
      dirty: () => dirty,
      disabled: () => !active() || editing,
      discard,
      review,
      saved,
    }),
  );
</script>

<div class="flex flex-wrap gap-2">
  <Button
    variant="neutral"
    aria-haspopup="dialog"
    disabled={disabled || locked || stale}
    onclick={show}
  >
    {m.conversation_settings_details()}
  </Button>
  {#if title}
    <Button
      variant="quiet"
      {disabled}
      onclick={() => {
        undo("title");
      }}
    >
      {m.published_activity_review_undo()} · {m.conversation_settings_name()}
    </Button>
  {/if}
  {#if body}
    <Button
      variant="quiet"
      {disabled}
      onclick={() => {
        undo("body");
      }}
    >
      {m.published_activity_review_undo()} · {m.conversation_settings_description()}
    </Button>
  {/if}
</div>
{#if locked}
  <p role="status">{m.published_mapping_title_locked()}</p>
{/if}
<EditorDialog
  bind:open={
    () => !!opening,
    (open) => {
      if (!open) opening = undefined;
    }
  }
  dirty={!!opening &&
    (nextTitle !== opening.title || nextBody !== opening.body)}
  dir={getTextDirection()}
  title={m.conversation_settings_details()}
  closeLabel={m.workspace_dialog_close()}
>
  <div class="grid gap-3">
    <Field
      label={m.conversation_settings_name()}
      bind:value={nextTitle}
      readonly={disabled || locked}
      inputProps={{ maxlength: MAX_LENGTH_CONVERSATION_TITLE, required: true }}
      error={!nextTitle.trim()
        ? m.conversation_settings_name_required()
        : undefined}
    />
    <RichTextEditor
      label={m.conversation_settings_description()}
      value={nextBody}
      onValueChange={(value: string) => {
        nextBody = value;
      }}
      disabled={disabled || locked}
      placeholder={m.conversation_settings_add_description()}
      invalidMessage={bodyStatus.failure === "html_too_long"
        ? m.authoring_item_too_large()
        : bodyStatus.failure
          ? m.conversation_settings_description_too_long({
              limit: formatExactAmount(MAX_LENGTH_CONVERSATION_BODY),
            })
          : undefined}
      countLabel={formatCharacterCount({
        count: bodyStatus.characterCount,
        limit: MAX_LENGTH_CONVERSATION_BODY,
      })}
    />
    {#if locked}<p role="status">{m.published_mapping_title_locked()}</p>{/if}
  </div>
  {#snippet footer(close: () => void)}
    <Button variant="neutral" onclick={close}
      >{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      disabled={disabled || locked || invalid}
      onclick={done}
    >
      {m.authoring_done()}
    </Button>
  {/snippet}
</EditorDialog>
{#if local?.kind === "blocked"}
  <p role="alert">{local.message}</p>
{:else if local?.kind === "conflict"}
  <p role="status">{m.published_comparison_stale_edit()}</p>
{/if}
{#if "kind" in setup}
  <PublishedComparisonEditor bind:this={editor} {setup} {stale} />
{:else}
  <PublishedQvItems
    bind:this={editor}
    {setup}
    {stale}
    conflict={local?.kind === "conflict" &&
      local.conflicts.some(
        ({ key }) => key === "order" || key.startsWith("item:"),
      )}
  />
{/if}
{#if editor}
  {@const participation = editor.previewParticipation()}
  <PublishedActivityPreview
    {conversationSlugId}
    {userId}
    {method}
    closed={setup.isClosed}
    baseline={{
      title: setup.conversationTitle,
      body: setup.conversationBody ?? "",
      sourceVersion: setup.sourceVersion,
      statements:
        "kind" in setup
          ? setup.seedItems.map(
              ({ itemSlugId: id, content, sourceVersion }) => ({
                id,
                content,
                sourceVersion,
              }),
            )
          : setup.itemSet.items.map(
              ({ slugId: id, content, sourceVersion }) => ({
                id,
                content,
                sourceVersion,
              }),
            ),
    }}
    settings={{
      title: name,
      description,
      participation: {
        kind: "prioritizing",
        method: "kind" in setup ? setup.comparisonMethod : "qv",
        allowParticipantStatements: participation.allowParticipantStatements,
        allowOpposition: "itemSet" in setup && setup.allowOpposition,
      },
    }}
    content={{
      statements: participation.statements,
      responses: [],
      format: [],
    }}
    disabled={disabled ||
      editing ||
      local?.kind === "blocked" ||
      local?.kind === "conflict"}
  />
{/if}
