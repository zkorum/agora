<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { refreshActivityReports } from "#lib/api/activity-report-cache.js";
  import { refreshDraftOverview } from "#lib/api/draft-cache.js";
  import { projectConversationOrderKey } from "#lib/api/project-management-cache.js";
  import {
    type PublishedMappingSetup as Setup,
    publishedMappingSetupKey,
  } from "#lib/api/published-mapping-setup.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
  import type { PublishedReview } from "$logic/agora/published-activity-review.js";
  import ConversationMethodPanel from "$ui/agora/conversation-method-panel.svelte";
  import type { ConversationMethodPanelProps } from "$ui/agora/view-types.js";
  import HelpComparisonCard from "$ui/shared/help-comparison-card.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import { MAX_LENGTH_CONVERSATION_TITLE } from "../../../../../shared/src/shared.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import ParticipantMappingOpinions from "./participant-mapping-opinions.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityDetails from "./published-activity-details.svelte";
  import PublishedActivityPreview from "./published-activity-preview.svelte";
  import PublishedMappingAnalysisSettings from "./published-mapping-analysis-settings.svelte";
  import {
    type MappingEditTarget,
    type MappingProposal,
    reviewPublishedMapping,
    voteLabel,
  } from "./published-mapping-review.js";
  import PublishedMappingSeeds from "./published-mapping-seeds.svelte";

  let {
    setup,
    conversationSlugId,
    userId,
    readFresh,
  }: {
    setup: Setup;
    conversationSlugId: string;
    userId: string;
    readFresh: () => Promise<Setup | undefined>;
  } = $props();
  const session = getProjectManagementSession();
  const toolbar = getManagementToolbar();
  const cache = useQueryClient();
  const visit = getActivityPreviewVisit();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  let edits = $state<MappingProposal>({ changes: [], additions: [] });
  const dirty = $derived(
    !!edits.title ||
      !!edits.description ||
      !!edits.votingPresentation ||
      !!edits.allowParticipantStatements ||
      !!edits.aiLabelingEnabled ||
      !!edits.preferredOpinionGroupCount ||
      edits.changes.length > 0 ||
      edits.additions.length > 0,
  );
  const disabled = $derived(
    setup.titleEditing !== "allowed" ||
      visit.publishedBusy ||
      session.userId !== userId,
  );
  const name = $derived(edits.title?.value ?? setup.conversationTitle);
  const body = $derived(
    edits.description?.value ?? setup.conversationBody ?? "",
  );
  const bodyStatus = $derived(getProjectBodyStatus(body));
  const invalid = $derived(
    (!!edits.title &&
      (!name.trim() || name.length > MAX_LENGTH_CONVERSATION_TITLE)) ||
      (!!edits.description && !!bodyStatus.failure),
  );
  const votingPresentation = $derived(
    edits.votingPresentation?.value ?? setup.votingPresentation,
  );
  const presentations = $derived<
    ConversationMethodPanelProps<Setup["votingPresentation"]>["items"]
  >([
    {
      value: "list",
      label: voteLabel("list"),
      description: m.published_mapping_list_help(),
      icon: "list",
      disabled,
    },
    {
      value: "one_at_a_time",
      label: voteLabel("one_at_a_time"),
      description: m.published_mapping_one_at_a_time_help(),
      icon: "panel",
      disabled,
    },
  ]);
  const allow = $derived(
    edits.allowParticipantStatements?.value ??
      (setup.participantStatements.supported &&
        setup.participantStatements.enabled),
  );
  const groupCount = $derived(
    edits.preferredOpinionGroupCount
      ? edits.preferredOpinionGroupCount.value
      : setup.preferredOpinionGroupCount,
  );
  const statements = $derived([
    ...setup.seedOpinions.flatMap((seed) => {
      // Hidden seeds remain removable from Setup, never visible in Preview.
      if (!seed.editing.allowed && seed.editing.reason !== "has_votes")
        return [];
      const change = edits.changes.find((row) => row.slugId === seed.slugId);
      return change?.action === "delete"
        ? []
        : [{ id: seed.slugId, content: change?.content ?? seed.content }];
    }),
    ...edits.additions,
  ]);
  const previewBlocked = $derived.by(() => {
    if (!dirty) return false;
    if (invalid) return true;
    const result = reviewPublishedMapping({
      current: setup,
      proposal: edits,
      undo,
    });
    return result.kind === "conflict" || result.kind === "blocked";
  });

  export function previewContent() {
    return { title: name, description: body };
  }

  function undo(target: MappingEditTarget) {
    if (typeof target === "string") edits[target] = undefined;
    else if ("slugId" in target)
      edits.changes = edits.changes.filter(
        ({ slugId }) => slugId !== target.slugId,
      );
    else edits.additions = edits.additions.filter(({ id }) => id !== target.id);
  }
  function active() {
    return mounted && session.userId === userId && !!session.client;
  }

  async function freshSetup() {
    const project = setup.projectSlugId;
    if (!active()) throw new SessionChangedError();
    const current = await readFresh();
    if (!active() || current?.projectSlugId !== project)
      throw new SessionChangedError();
    return current;
  }
  async function review(): Promise<PublishedReview> {
    const proposal = $state.snapshot(edits);
    const current = await freshSetup();
    return reviewPublishedMapping({ current, proposal, undo });
  }
  async function saved() {
    if (!active()) return;
    const { projectSlugId } = setup;
    refreshDraftOverview({ cache, userId, projectSlugId });
    void cache.invalidateQueries({
      queryKey: [projectConversationOrderKey, userId, projectSlugId],
    });
    void cache.invalidateQueries({ queryKey: ["participant-project-page"] });
    void cache.invalidateQueries({
      queryKey: ["conversation-page", conversationSlugId],
    });
    void cache.invalidateQueries({
      predicate: ({ queryKey }) =>
        queryKey[0] === "branded-conversation-page" &&
        queryKey[2] === conversationSlugId,
    });
    void refreshActivityReports({
      cache,
      conversationSlugId,
      method: "mapping",
      mode: "invalidate",
    });
    const queryKey = [publishedMappingSetupKey, userId, conversationSlugId];
    await cache.cancelQueries({ queryKey });
    await cache.invalidateQueries({ queryKey, refetchType: "none" });
    await freshSetup();
  }

  onDestroy(
    visit.registerPublished({
      section: "setup",
      method: () => "polis",
      dirty: () => dirty,
      // A newly locked seed still needs Review so it can be set aside.
      disabled: () => invalid || !active(),
      discard: () => {
        edits = { changes: [], additions: [] };
      },
      review,
      saved,
    }),
  );
</script>

<PublishedActivityPreview
  {conversationSlugId}
  {userId}
  method="mapping"
  preferredGroupCount={edits.preferredOpinionGroupCount?.value}
  baseline={{
    title: setup.conversationTitle,
    body: setup.conversationBody ?? "",
    sourceVersion: setup.sourceVersion,
    statements: setup.seedOpinions.map(
      ({ slugId, content, sourceVersion }) => ({
        id: slugId,
        content,
        sourceVersion,
      }),
    ),
  }}
  settings={{
    title: name.trim(),
    description: body,
    participation: {
      kind: "polis",
      votingPresentation,
      allowNewOpinions: allow,
    },
  }}
  content={{ statements, responses: [], format: [] }}
  disabled={visit.publishedBusy || previewBlocked}
  closed={setup.isClosed}
/>
{#snippet details()}
  <PublishedActivityDetails
    title={name}
    description={body}
    {disabled}
    ontitle={({ original, mine }: { original: string; mine: string }) => {
      const expected = edits.title?.expected ?? original;
      edits.title = mine === expected ? undefined : { expected, value: mine };
    }}
    ondescription={({ original, mine }: { original: string; mine: string }) => {
      const expected = edits.description?.expected ?? original;
      edits.description =
        mine === getProjectBodyStatus(expected).html
          ? undefined
          : { expected, value: mine };
    }}
  />
  {#if setup.titleEditing !== "allowed"}
    <p role="status">{m.published_mapping_title_locked()}</p>
  {/if}
{/snippet}
{#snippet analysis()}
  <PublishedMappingAnalysisSettings
    aiLabelingEnabled={edits.aiLabelingEnabled?.value ??
      setup.aiLabelingEnabled}
    preferredOpinionGroupCount={groupCount}
    {disabled}
    onlabels={(change: NonNullable<MappingProposal["aiLabelingEnabled"]>) => {
      const expected = edits.aiLabelingEnabled?.expected ?? change.expected;
      edits.aiLabelingEnabled =
        change.value === expected
          ? undefined
          : { expected, value: change.value };
    }}
    ongroups={(
      change: NonNullable<MappingProposal["preferredOpinionGroupCount"]>,
    ) => {
      const expected = edits.preferredOpinionGroupCount
        ? edits.preferredOpinionGroupCount.expected
        : change.expected;
      edits.preferredOpinionGroupCount =
        change.value === expected
          ? undefined
          : { expected, value: change.value };
    }}
  />
{/snippet}

<div class="contents" {@attach toolbar.register({ details, analysis })}>
  <ConversationMethodPanel
    title={m.published_mapping_presentation()}
    items={presentations}
    selected={votingPresentation}
    onselect={(value: Setup["votingPresentation"]) => {
      const expected =
        edits.votingPresentation?.expected ?? setup.votingPresentation;
      edits.votingPresentation =
        value === expected ? undefined : { expected, value };
    }}
  >
    {#snippet actions()}
      <HelpDialog
        title={m.published_mapping_presentation()}
        description={m.authoring_demo_help()}
        dir={getTextDirection()}
      >
        <div
          class="
            grid gap-3
            md:grid-cols-2
          "
        >
          {#each presentations as item (item.value)}
            <HelpComparisonCard
              title={item.label}
              description={item.description}
            >
              {#snippet icon()}<Icon name={item.icon} size={20} />{/snippet}
              <ParticipantMappingOpinions
                published={[
                  m.demo_trees(),
                  m.demo_buses(),
                  m.demo_crossings(),
                ].map((content, index) => ({
                  id: String(index),
                  content,
                  identity: { kind: "seed" as const },
                }))}
                votingPresentation={item.value}
                localSubmissions={[]}
                filter="discover"
                activityOpen
                paused={false}
                onboardingRequired={false}
                allowParticipation={() => true}
                editSubmission={() => false}
                deleteOpinion={() => false}
                focusFallback={() => undefined}
              />
            </HelpComparisonCard>
          {/each}
        </div>
      </HelpDialog>
    {/snippet}
  </ConversationMethodPanel>
</div>
<PublishedMappingSeeds
  {setup}
  {conversationSlugId}
  {disabled}
  busy={visit.publishedBusy}
  bind:changes={edits.changes}
  bind:additions={edits.additions}
  onstale={async () => {
    try {
      await freshSetup();
    } catch {
      /* The scoped setup query offers Retry. */
    }
  }}
>
  <SettingRow
    title={m.conversation_settings_allow_opinions()}
    description={m.conversation_settings_participant_submissions_help()}
    icon="message"
    disabled={disabled || !setup.participantStatements.supported}
    bind:checked={
      () => allow,
      (value: boolean) => {
        if (disabled || !setup.participantStatements.supported) return;
        const expected =
          edits.allowParticipantStatements?.expected ??
          setup.participantStatements.enabled;
        edits.allowParticipantStatements =
          value === expected ? undefined : { expected, value };
      }
    }
  />
</PublishedMappingSeeds>
{#if setup.titleEditing !== "allowed"}
  <p role="status">{m.published_mapping_title_locked()}</p>
{/if}
{#if previewBlocked && !invalid}
  <p role="alert">{m.published_comparison_stale_edit()}</p>
{/if}
