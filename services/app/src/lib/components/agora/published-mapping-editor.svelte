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
  import {
    getProjectBodyStatus,
    projectBodyCharacterLimit,
  } from "$logic/agora/project-rich-text.js";
  import type { PublishedReview } from "$logic/agora/published-activity-review.js";
  import { formatCharacterCount } from "$logic/shared/format-amount.js";
  import ConversationMethodPanel from "$ui/agora/conversation-method-panel.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import Select from "$ui/shared/select.svelte";

  import { MAX_LENGTH_CONVERSATION_TITLE } from "../../../../../shared/src/shared.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityPreview from "./published-activity-preview.svelte";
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
    readSetup,
  }: {
    setup: Setup;
    conversationSlugId: string;
    userId: string;
    readSetup: () => Promise<Setup | "unavailable" | undefined>;
  } = $props();
  const session = getProjectManagementSession();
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
  const groupChoices = $derived([
    { value: "auto", label: m.polis_controls_auto() },
    ...[2, 3, 4, 5, 6].map((count) => ({
      value: String(count),
      label: m.polis_controls_groups({ count }),
    })),
  ]);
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
    const project = setup.projectManagementSlugId;
    if (!active()) throw new SessionChangedError();
    const current = await readSetup();
    if (
      !active() ||
      !current ||
      current === "unavailable" ||
      current.projectManagementSlugId !== project
    )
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
    const { projectManagementSlugId } = setup;
    refreshDraftOverview({ cache, userId, projectManagementSlugId });
    void cache.invalidateQueries({
      queryKey: [projectConversationOrderKey, userId, projectManagementSlugId],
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
<Field
  label={m.conversation_settings_name()}
  readonly={disabled}
  bind:value={
    () => name,
    (value: string) => {
      const expected = edits.title?.expected ?? setup.conversationTitle;
      edits.title = value === expected ? undefined : { expected, value };
    }
  }
  inputProps={{ maxlength: MAX_LENGTH_CONVERSATION_TITLE }}
  error={!name.trim() ? m.conversation_settings_name_required() : undefined}
/>
<RichTextEditor
  label={m.conversation_settings_description()}
  placeholder={m.conversation_settings_add_description()}
  value={body}
  {disabled}
  onValueChange={(value: string) => {
    const expected =
      edits.description?.expected ?? setup.conversationBody ?? "";
    edits.description =
      getProjectBodyStatus(value).html === getProjectBodyStatus(expected).html
        ? undefined
        : { expected, value };
  }}
  countLabel={formatCharacterCount({
    count: bodyStatus.characterCount,
    limit: projectBodyCharacterLimit,
  })}
  invalidMessage={bodyStatus.failure ? m.authoring_item_too_large() : undefined}
/>
<ConversationMethodPanel
  title={m.published_mapping_presentation()}
  items={[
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
  ]}
  selected={votingPresentation}
  onselect={(value: Setup["votingPresentation"]) => {
    const expected =
      edits.votingPresentation?.expected ?? setup.votingPresentation;
    edits.votingPresentation =
      value === expected ? undefined : { expected, value };
  }}
/>
<CheckboxField
  label={m.conversation_settings_allow_opinions()}
  disabled={disabled || !setup.participantStatements.supported}
  bind:checked={
    () => allow,
    (value: boolean) => {
      if (!setup.participantStatements.supported) return;
      const expected =
        edits.allowParticipantStatements?.expected ??
        setup.participantStatements.enabled;
      edits.allowParticipantStatements =
        value === expected ? undefined : { expected, value };
    }
  }
/>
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
/>
<CheckboxField
  label={m.conversation_settings_ai_labels()}
  {disabled}
  bind:checked={
    () => edits.aiLabelingEnabled?.value ?? setup.aiLabelingEnabled,
    (value: boolean) => {
      const expected =
        edits.aiLabelingEnabled?.expected ?? setup.aiLabelingEnabled;
      edits.aiLabelingEnabled =
        value === expected ? undefined : { expected, value };
    }
  }
/>
<Select
  type="single"
  variant="field"
  label={m.conversation_settings_preferred_groups()}
  items={groupChoices}
  value={String(groupCount ?? "auto")}
  placeholder={m.polis_controls_auto()}
  {disabled}
  onValueChange={(selected: string | undefined) => {
    if (!selected) return;
    const value = selected === "auto" ? null : Number(selected);
    const expected = edits.preferredOpinionGroupCount
      ? edits.preferredOpinionGroupCount.expected
      : setup.preferredOpinionGroupCount;
    edits.preferredOpinionGroupCount =
      value === expected ? undefined : { expected, value };
  }}
/>
{#if setup.titleEditing !== "allowed"}
  <p role="status">{m.published_mapping_title_locked()}</p>
{/if}
{#if previewBlocked && !invalid}
  <p role="alert">{m.published_comparison_stale_edit()}</p>
{/if}
