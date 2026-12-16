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
  import ConversationMethodPanel from "$ui/agora/conversation-method-panel.svelte";
  import { prioritizationMethodChoices } from "$ui/agora/prioritization-method.js";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import PrioritizationMethodGuide from "./prioritization-method-guide.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityDetails from "./published-activity-details.svelte";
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
  const toolbar = getManagementToolbar();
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
  const selectedMethod = $derived(
    "kind" in setup ? setup.comparisonMethod : "qv",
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
  const editing = $derived(!editor || editor.editing());
  const local = $derived(
    items && dirty
      ? reviewPrioritizationSetup({ setup, ...items, title, body, undo })
      : undefined,
  );

  export function previewContent() {
    if (active()) return { title: name, description };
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
    editor?.discardPreview();
  }

  // Details, statements, order and admission must all see the same primary
  // snapshot. An item-only participation lock does not lock the details.
  async function review(): Promise<PublishedReview> {
    if (!active() || !items) throw new SessionChangedError();
    const snapshot = { ...items, title, body, undo };
    const project = setup.projectSlugId;
    const current = await readFresh();
    if (
      !active() ||
      current?.projectSlugId !== project ||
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
    const projectSlugId = setup.projectSlugId;
    refreshDraftOverview({ cache, userId, projectSlugId });
    void refreshActivityReports({
      cache,
      conversationSlugId,
      method,
      mode: "invalidate",
    });
    void cache.invalidateQueries({
      queryKey: [projectConversationOrderKey, userId, projectSlugId],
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

{#snippet details()}
  <PublishedActivityDetails
    title={name}
    {description}
    disabled={disabled || stale || locked}
    ontitle={({ original, mine }: DetailEdit) => {
      title = stageDetail({ original: title?.original ?? original, mine });
    }}
    ondescription={({ original, mine }: DetailEdit) => {
      body = stageDetail({
        original: body?.original ?? getProjectBodyStatus(original).html,
        mine,
      });
    }}
  />
  {#if locked}<p role="status">{m.published_mapping_title_locked()}</p>{/if}
{/snippet}

<div class="contents" {@attach toolbar.register({ details })}>
  <ConversationMethodPanel
    title={m.draft_preview_method()}
    description={m.project_detail_prioritization_description()}
    items={prioritizationMethodChoices().map((item) => ({
      ...item,
      disabled: true,
    }))}
    selected={selectedMethod}
    onselect={() => undefined}
  >
    {#snippet actions()}
      <PrioritizationMethodGuide {selectedMethod} dir={getTextDirection()} />
    {/snippet}
  </ConversationMethodPanel>
</div>
{#if locked}
  <p role="status">{m.published_mapping_title_locked()}</p>
{/if}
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
        method: selectedMethod,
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
