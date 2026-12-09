<script lang="ts">
  import type { Snippet } from "svelte";

  import {
    type ConversationSetup,
    conversationSetupSchema,
    linkedConversationSetupSchema,
  } from "#lib/api/agora/conversation-setup.js";
  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";
  import {
    type LinkedConversationSource,
    pendingMappingResponseIds,
  } from "$logic/agora/linked-conversation.js";
  import type { ParticipantDestination } from "$logic/agora/participant-paths.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import ActivityPreviewDialog from "./activity-preview-dialog.svelte";
  import { activityPreviewInput } from "./activity-preview-input.js";
  import ActivitySharePopover from "./activity-share-popover.svelte";
  import CloseActivityRows from "./close-activity-rows.svelte";
  import {
    createCloseActivitySelection,
    openPluralVotingMappings,
    participationRankingConfig,
  } from "./close-activity-selection.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import EditorDialog from "./editor-dialog.svelte";
  let {
    settings,
    setup,
    linkedSource,
    projectSources,
    createBlockedReason,
    blockedReasonId,
    content,
    manualStatementCount,
    status,
    destination,
    onstatus,
    onvisibility,
    pending,
    dirty,
    oncreate,
    onsettings,
    emailUpdateShortcut,
    project,
    dir,
  }: {
    settings: ConversationEditorSettings;
    setup: ConversationSetup | undefined;
    linkedSource: LinkedConversationSource | undefined;
    projectSources: readonly LinkedConversationSource[];
    createBlockedReason: string | undefined;
    blockedReasonId: string;
    content: AuthoringContent;
    manualStatementCount: number | undefined;
    status: "open" | "closed" | "draft";
    destination?: ParticipantDestination;
    onstatus: (input: {
      status: "open" | "closed";
      closeMappingIds?: string[];
    }) => Promise<boolean>;
    onvisibility: (opener: HTMLElement) => void;
    pending: boolean;
    dirty: boolean;
    oncreate: (input: {
      closeSourceOnPublish: boolean;
      closeMappingIds: string[];
    }) => Promise<boolean>;
    onsettings: (e: MouseEvent) => void;
    emailUpdateShortcut: Snippet;
    project: ParticipantProject;
    dir: "ltr" | "rtl";
  } = $props();
  let shareOpen = $state(false);
  let previewOpen = $state(false);
  let previewOpener = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  let shareAfterDialog = false;
  let createOpen = $state(false);
  // Consent belongs to the open source shown in this confirmation, not to
  // another source that appears or opens while the dialog is on screen.
  const selection = createCloseActivitySelection();
  const mappings = $derived(
    openPluralVotingMappings({
      config: participationRankingConfig(settings.participation),
      linkedSourceId: settings.linkedConversation?.sourceId,
      sources: projectSources,
    }),
  );
  const openLink = $derived(
    linkedSource?.status === "open" && settings.linkedConversation
      ? linkedSource
      : undefined,
  );
  const additionalMappings = $derived(
    mappings.filter((source) => source.id !== openLink?.id),
  );
  const closeCandidates = $derived(
    openLink ? [openLink, ...additionalMappings] : additionalMappings,
  );
  let failed = $state(false),
    busy = $state(false);
  const previewBlocked = $derived(
    settings.participation.kind === "gathering" && !!createBlockedReason,
  );
  const confirmation = $derived.by(() => {
    if (!createOpen || status !== "draft") return undefined;
    if (createBlockedReason !== undefined)
      return { ready: false, description: createBlockedReason };
    if (
      settings.participation.kind === "prioritizing" &&
      settings.participation.method === undefined
    )
      return {
        ready: false,
        description: m.authoring_choose_method_before_create(),
      };
    const schema = settings.linkedConversation
      ? linkedConversationSetupSchema
      : conversationSetupSchema;
    if (setup && schema.safeParse(setup).success)
      return { ready: true, description: m.authoring_create_help() };
    return {
      ready: false,
      description:
        !settings.linkedConversation &&
        setup &&
        "seedStatements" in setup &&
        setup.seedStatements.length === 0
          ? m.authoring_qv_min()
          : m.authoring_check_content(),
    };
  });
  // Publication owns the submitted setup and source choice. Leaving this
  // visit cannot discard either; keep local dismissal locked until it settles.
  const locked = $derived(busy || pending);
  const pendingResponseCount = $derived(
    createOpen &&
      settings.participation.kind === "polis" &&
      linkedSource &&
      settings.linkedConversation
      ? pendingMappingResponseIds({
          source: linkedSource,
          link: settings.linkedConversation,
        }).length
      : 0,
  );
  const canCreate = $derived(confirmation?.ready === true && !locked);
  let opener = $state<HTMLButtonElement | HTMLAnchorElement | null>(null);
  async function create() {
    if (!canCreate) return;
    busy = true;
    failed = false;
    try {
      if (
        await oncreate({
          closeSourceOnPublish: !!openLink && selection.includes(openLink.id),
          closeMappingIds: selection.ids(additionalMappings),
        })
      ) {
        shareAfterDialog = true;
        createOpen = false;
      } else failed = true;
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
  function openCreate() {
    selection.reset([
      ...(openLink && settings.linkedConversation?.closeSourceOnPublish
        ? [openLink.id]
        : []),
      ...additionalMappings.map(({ id }) => id),
    ]);
    createOpen = true;
    failed = false;
  }
</script>

<Button
  bind:ref={previewOpener}
  size="icon"
  variant="neutral"
  aria-label={m.activity_preview_title()}
  disabled={previewBlocked}
  aria-describedby={previewBlocked ? blockedReasonId : undefined}
  aria-haspopup="dialog"
  onclick={() => (previewOpen = true)}><Icon name="eye" /></Button
>
<ActivityPreviewDialog
  bind:open={previewOpen}
  opener={previewOpener}
  getInput={() =>
    activityPreviewInput({
      settings,
      project,
      content,
      setup,
      linkedSource,
      manualStatementCount,
      closed: status === "closed",
      dir,
    })}
  {dir}
/>
<Button
  size="icon"
  variant="neutral"
  disabled={pending}
  aria-label={m.conversation_settings_title()}
  aria-haspopup="dialog"
  onclick={onsettings}><Icon name="settings" /></Button
>
{@render emailUpdateShortcut()}
{#if status !== "draft"}{#if !dirty}<ActivitySharePopover
      bind:open={shareOpen}
      {status}
      {destination}
      {pending}
      {dir}
      {onstatus}
      {mappings}
      title={settings.title}
      {onvisibility}
    />{/if}
{:else}<Button
    bind:ref={opener}
    size="control"
    variant="solid"
    class="max-md:min-h-10 max-md:px-2.5"
    aria-haspopup="dialog"
    disabled={pending || !!createBlockedReason}
    aria-describedby={createBlockedReason ? blockedReasonId : undefined}
    aria-label={m.authoring_create()}
    onclick={openCreate}
    ><span class="md:hidden">{m.authoring_create_short()}</span><span
      class="max-md:hidden">{m.authoring_create()}</span
    ></Button
  >{/if}
<EditorDialog
  headingRole="confirmation"
  dirty={selection.dirty}
  guardNavigation={!busy}
  busy={locked}
  bind:open={createOpen}
  {dir}
  title={m.authoring_create()}
  description={confirmation?.description}
  closeLabel={m.workspace_dialog_close()}
  footer={createFooter}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      if (shareAfterDialog) {
        event.preventDefault();
        shareAfterDialog = false;
        shareOpen = true;
        return;
      }
      if (opener?.isConnected) {
        event.preventDefault();
        opener.focus({ preventScroll: true });
      }
    },
  }}
>
  <div class="grid gap-4">
    <div class="flex flex-wrap items-center gap-2">
      <ConversationBadge
        kind={settings.participation.kind}
        method={settings.participation.kind === "prioritizing"
          ? settings.participation.method
          : undefined}
      />
      <h3 dir="auto" class="font-semibold wrap-anywhere text-ink-darker">
        {settings.title.trim() || m.project_workspace_activity_untitled()}
      </h3>
    </div>
    {#if pendingResponseCount}
      <p class="text-sm text-ink-light"
        >{m.linked_mapping_new_responses({
          count: formatAmount(pendingResponseCount),
        })}</p
      >
    {/if}
    <CloseActivityRows
      sources={closeCandidates}
      {selection}
      disabled={locked}
    />
  </div>
  {#if failed}<p role="alert">{m.authoring_action_failed()}</p>{/if}
</EditorDialog>

{#snippet createFooter(requestClose: () => void)}
  <Button variant="neutral" disabled={locked} onclick={requestClose}
    >{m.project_create_cancel()}</Button
  ><Button variant="solid" disabled={!canCreate} onclick={create}
    >{m.authoring_create()}</Button
  >
{/snippet}
