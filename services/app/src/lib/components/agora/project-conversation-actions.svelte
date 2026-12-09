<script lang="ts">
  import { composeSetup } from "#lib/api/agora/compose-setup.js";
  import { draftAuthoringInputs } from "#lib/api/agora/draft-authoring.js";
  import { participantProject } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    eligibleLinkedSources,
    isLinkedSourceReady,
    type LinkedConversationSource,
  } from "$logic/agora/linked-conversation.js";
  import type { WorkspaceProject } from "$logic/agora/project-creation.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ConversationActionMenu from "$ui/agora/conversation-action-menu.svelte";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import ActivityPreviewDialog from "./activity-preview-dialog.svelte";
  import {
    type ActivityPreviewInput,
    activityPreviewInput,
  } from "./activity-preview-input.js";
  import CloseActivityRows from "./close-activity-rows.svelte";
  import {
    createCloseActivitySelection,
    openPluralVotingMappings,
  } from "./close-activity-selection.svelte.js";
  import EditorDialog from "./editor-dialog.svelte";
  import ParticipantLinkActions from "./participant-link-actions.svelte";
  import WorkspaceDeletion from "./workspace-deletion.svelte";

  let {
    project,
    conversation,
    sources,
    dir,
    pending,
    onduplicate,
    onlink,
    canDelete,
    ondeleted,
  }: {
    project: WorkspaceProject;
    conversation: LinkedConversationSource;
    sources: readonly LinkedConversationSource[];
    dir: "ltr" | "rtl";
    pending: boolean;
    onduplicate: () => void;
    onlink: (() => void) | undefined;
    canDelete: boolean;
    ondeleted: () => void;
  } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  const id = $props.id();
  const title = $derived(
    conversation.title.trim() || m.project_workspace_activity_untitled(),
  );
  const label = $derived(m.project_conversation_actions_title({ title }));
  const destination = $derived({
    projectSlug: project.projectSlug,
    conversationId: conversation.id,
  });
  const locked = $derived(
    pending ||
      workspace.isUpdatingCreatedConversation ||
      workspace.isPublishingConversationDraft ||
      workspace.isSavingConversationDraftSettings,
  );
  let triggerRef = $state.raw<HTMLButtonElement | null>(null);
  let preview = $state.raw<ActivityPreviewInput>();
  let previewOpen = $state(false);
  let confirmation = $state.raw<{
    status: "open" | "closed";
    revision: number;
  }>();
  let confirmOpen = $state(false);
  let deleteOpen = $state(false);
  let failed = $state(false);
  let submitting = $state(false);
  const selection = createCloseActivitySelection();
  const savedActivity = $derived(
    conversation.status === "draft"
      ? undefined
      : workspace.getCreatedConversation(destination),
  );
  const mappings = $derived(
    openPluralVotingMappings({
      linkedSourceId: savedActivity?.linkedConversation?.sourceId,
      config:
        savedActivity?.setup.conversationType === "prioritizing" &&
        savedActivity.setup.prioritizationType === "qv"
          ? savedActivity.setup.rankingConfig
          : undefined,
      sources,
    }),
  );

  function restoreFocus(event: Event) {
    if (triggerRef?.isConnected) {
      event.preventDefault();
      triggerRef.focus({ preventScroll: true });
    }
  }
  const draft = $derived(
    conversation.status === "draft"
      ? workspace
          .getConversationDrafts(project.projectSlug)
          .find((row) => row.id === conversation.id)
      : undefined,
  );
  const inputs = $derived(draft && draftAuthoringInputs(draft));
  const linkedSource = $derived(
    draft && inputs?.settings.linkedConversation
      ? eligibleLinkedSources({
          sources,
          targetId: draft.id,
          targetType: draft.conversationType,
        }).find(
          (row) => row.id === inputs.settings.linkedConversation?.sourceId,
        )
      : undefined,
  );
  const previewBlock = $derived.by(() => {
    const settings = inputs?.settings;
    if (settings?.participation.kind !== "gathering") return undefined;
    if (!settings.linkedConversation)
      return settings.participation.gatheringMode === "amend"
        ? m.linked_picker_choose()
        : undefined;
    if (!linkedSource) return m.linked_create_unavailable();
    return isLinkedSourceReady(linkedSource)
      ? undefined
      : m.linked_open_source_not_ready({ title: linkedSource.title });
  });
  function openPreview(close: CloseActionMenu) {
    if (!inputs || previewBlock) return;
    const snapshot = activityPreviewInput({
      ...inputs,
      setup: composeSetup({ ...inputs, linkedSource }),
      linkedSource,
      project: participantProject(project),
      manualStatementCount: inputs.content.statements.length,
      closed: false,
      dir,
    });
    close(() => {
      preview = snapshot;
      previewOpen = true;
    });
  }
  function confirmStatus(close: CloseActionMenu) {
    if (locked) return;
    const saved = savedActivity;
    if (!saved) return;
    const status = saved.status === "open" ? "closed" : "open";
    close(() => {
      confirmation = { status, revision: saved.revision };
      selection.reset(status === "open" ? mappings.map(({ id }) => id) : []);
      failed = false;
      confirmOpen = true;
    });
  }
  async function changeStatus() {
    if (!confirmOpen || !confirmation || submitting || locked) return;
    submitting = true;
    failed = false;
    try {
      const saved = await workspace.updateCreatedConversation({
        ...destination,
        expectedRevision: confirmation.revision,
        change: {
          kind: "status",
          status: confirmation.status,
          closeMappingIds:
            confirmation.status === "open"
              ? selection.ids(mappings)
              : undefined,
        },
      });
      if (saved) confirmOpen = false;
      else failed = true;
    } catch {
      failed = true;
    } finally {
      submitting = false;
    }
  }
</script>

<ConversationActionMenu {label} mobilePresentation="popover" bind:triggerRef>
  {#snippet trigger()}
    <span
      class="grid size-11 place-items-center text-ink-light"
      aria-hidden="true"
    >
      <Icon name="more" size={18} />
    </span>
  {/snippet}
  {#snippet children(open: boolean, close: CloseActionMenu)}
    <div class="grid gap-0.5">
      {#if conversation.status === "draft"}
        <Button
          variant="quiet"
          size="control"
          class="
            min-h-11 justify-start gap-3 px-3 text-start whitespace-normal
          "
          disabled={!draft || !!previewBlock}
          aria-describedby={previewBlock ? `${id}-blocked` : undefined}
          aria-haspopup="dialog"
          onclick={() => {
            openPreview(close);
          }}
        >
          <Icon name="eye" size={16} />{m.activity_preview_title()}
        </Button>
        {#if previewBlock}<p
            class="px-3 text-sm text-ink-light"
            id={`${id}-blocked`}>{previewBlock}</p
          >{/if}
      {:else}
        <ParticipantLinkActions
          {destination}
          {open}
          source="workspace"
          projectCard
          onclose={close}
        />
      {/if}
      <Button
        variant="quiet"
        size="control"
        class="min-h-11 justify-start gap-3 px-3 text-start whitespace-normal"
        disabled={locked}
        onclick={() => {
          close(onduplicate);
        }}
      >
        <span class="icon-[lucide--copy] size-4 shrink-0" aria-hidden="true"
        ></span>{m.project_workspace_activity_duplicate()}
      </Button>
      {#if onlink}
        <Button
          variant="quiet"
          size="control"
          class="
            min-h-11 justify-start gap-3 px-3 text-start whitespace-normal
          "
          disabled={locked}
          aria-haspopup="dialog"
          onclick={() => {
            close(onlink);
          }}
        >
          <span class="icon-[lucide--link-2] size-4 shrink-0" aria-hidden="true"
          ></span>
          {m.project_conversation_actions_link_from()}
        </Button>
      {/if}
      {#if conversation.status !== "draft"}
        <Button
          variant="quiet"
          size="control"
          class="
            min-h-11 justify-start gap-3 px-3 text-start whitespace-normal
          "
          disabled={locked}
          aria-haspopup="dialog"
          onclick={() => {
            confirmStatus(close);
          }}
        >
          <span
            class={[
              conversation.status === "open"
                ? "icon-[lucide--pause]"
                : "icon-[lucide--play]",
              "size-4 shrink-0",
            ]}
            aria-hidden="true"
          ></span>
          {conversation.status === "open"
            ? m.project_conversation_actions_close()
            : m.project_conversation_actions_reopen()}…
        </Button>
      {/if}
      {#if canDelete}
        <hr class="my-1 border-sky-lighter" />
        <Button
          variant="danger"
          size="control"
          class="
            min-h-11 justify-start gap-3 border-transparent px-3 text-start
            whitespace-normal
          "
          disabled={locked}
          aria-haspopup="dialog"
          onclick={() => {
            close(() => {
              deleteOpen = true;
            });
          }}
        >
          <span
            class="icon-[lucide--trash-2] size-4 shrink-0"
            aria-hidden="true"
          ></span>
          {m.conversation_delete_action()}
        </Button>
      {/if}
    </div>
  {/snippet}
</ConversationActionMenu>
{#if deleteOpen && canDelete}
  <WorkspaceDeletion
    target={{
      kind: "conversation",
      projectSlug: project.projectSlug,
      conversation,
    }}
    {dir}
    opener={triggerRef}
    disabled={locked}
    bind:open={deleteOpen}
    {ondeleted}
  />
{/if}
{#if preview}
  {@const snapshot = preview}
  <ActivityPreviewDialog
    bind:open={previewOpen}
    opener={triggerRef}
    getInput={() => snapshot}
    {dir}
  />
{/if}
{#if confirmation}
  {@const action =
    confirmation.status === "closed"
      ? m.project_conversation_actions_close()
      : m.project_conversation_actions_reopen()}
  <EditorDialog
    bind:open={confirmOpen}
    {dir}
    headingRole="confirmation"
    title={action}
    description={confirmation.status === "closed"
      ? m.project_conversation_actions_close_confirm({ title })
      : m.project_conversation_actions_reopen_confirm({ title })}
    closeLabel={m.workspace_dialog_close()}
    busy={submitting}
    dirty={selection.dirty}
    contentProps={{ onCloseAutoFocus: restoreFocus }}
  >
    {#if confirmation.status === "open"}
      <div class="grid gap-3"
        ><CloseActivityRows
          sources={mappings}
          {selection}
          disabled={submitting || locked}
        /></div
      >
    {/if}
    {#if failed}<p role="alert" class="text-red-darkest"
        >{m.authoring_action_failed()}</p
      >{/if}
    {#snippet footer(requestClose)}
      <Button
        variant="neutral"
        size="control"
        disabled={submitting}
        onclick={requestClose}>{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        size="control"
        loading={submitting}
        disabled={locked}
        onclick={changeStatus}>{action}</Button
      >
    {/snippet}
  </EditorDialog>
{/if}
