<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { refreshConversationPages } from "#lib/api/activity-report-cache.js";
  import {
    publicGatheringFormatKey,
    publicGatheringResponsesKey,
  } from "#lib/api/gathering-participant-read.js";
  import { linkedSourceCatalogKey } from "#lib/api/linked-draft.js";
  import {
    projectConversationOrderKey,
    projectManagementNavigationKey,
  } from "#lib/api/project-management-cache.js";
  import { projectManagementOverviewKey } from "#lib/api/project-management-overview.js";
  import {
    managedGatheringResponsesKey,
    type PublishedGatheringSetup,
  } from "#lib/api/published-gathering.js";
  import { participationSettingsOptions } from "#lib/api/published-mapping-setup.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type { PublishedReview } from "$logic/agora/published-activity-review.js";
  import GatheringResponseFormatSummary from "$ui/agora/gathering-response-format-summary.svelte";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import DraftMethodGuide from "./draft-method-guide.svelte";
  import GatheringControls from "./gathering-controls.svelte";
  import { getManagementToolbar } from "./management-toolbar.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityDetails from "./published-activity-details.svelte";
  import PublishedActivityPreview from "./published-activity-preview.svelte";
  import PublishedConversationHeading from "./published-conversation-heading.svelte";
  import {
    reviewPublishedGathering,
    type StagedValue,
    stageValue,
  } from "./published-gathering-review.js";
  import { changeParticipationApproval } from "./published-participation-review.js";
  import { getPublishedPreviewSettings } from "./published-preview-settings.svelte.js";

  let {
    userId,
    conversationSlugId,
    background,
    setup,
    readFresh,
  }: {
    userId: string;
    conversationSlugId: string;
    background: boolean;
    setup: PublishedGatheringSetup;
    readFresh: () => Promise<PublishedGatheringSetup | undefined>;
  } = $props();
  const toolbar = getManagementToolbar();
  const session = getProjectManagementSession();
  const visit = getActivityPreviewVisit();
  const cache = useQueryClient();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const active = () => mounted && session.userId === userId;
  let title = $state.raw<StagedValue<string>>();
  let body = $state.raw<StagedValue<string>>();
  let admission = $state.raw<StagedValue<boolean>>();
  const { participation } = getPublishedPreviewSettings();
  const query = createQuery(() => ({
    ...participationSettingsOptions({
      client: session.client,
      getUserId: () => session.userId,
      conversationSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
    }),
    enabled: !background && active(),
  }));
  const saved = $derived(
    active() && query.data !== "unavailable" ? query.data : undefined,
  );
  const disabled = $derived(visit.publishedBusy || !active());
  const controlsDisabled = $derived(
    disabled ||
      !saved ||
      saved.isLocked ||
      query.isError ||
      query.failureCount > 0,
  );
  const name = $derived(title?.mine ?? setup.conversationTitle);
  const description = $derived(body?.mine ?? setup.conversationBody ?? "");
  const amendment = $derived(setup.gatheringMode === "amend");
  const allowNewResponses = $derived(
    !amendment || (admission?.mine ?? setup.allowNewResponses),
  );

  function changeApproval(value: boolean | null) {
    if (!saved || controlsDisabled) return;
    participation.set(
      changeParticipationApproval({
        edit: participation.current,
        saved,
        value,
      }),
    );
  }
  function undo(key: string) {
    if (!active()) return;
    if (key === "title") title = undefined;
    else if (key === "body") body = undefined;
    else if (key === "admission") admission = undefined;
  }
  function discard() {
    title = undefined;
    body = undefined;
    admission = undefined;
  }

  async function review(): Promise<PublishedReview> {
    if (!session.client || !active()) throw new SessionChangedError();
    const snapshot = { title, body, admission };
    const current = await readFresh();
    if (!current || !active() || current.projectSlugId !== setup.projectSlugId)
      return {
        kind: "blocked",
        message: m.participant_conversation_not_found(),
      };
    return reviewPublishedGathering({ ...snapshot, current, undo });
  }
  async function refreshSetup() {
    if (!active()) return;
    const project = setup.projectSlugId;
    const keys = [
      [managedGatheringResponsesKey, userId, conversationSlugId],
      [publicGatheringFormatKey, conversationSlugId],
      [publicGatheringResponsesKey, conversationSlugId],
      ["published-preview-content", conversationSlugId],
      [projectManagementOverviewKey, userId, project],
      [projectManagementNavigationKey, userId, project],
      [projectConversationOrderKey, userId, project],
      [linkedSourceCatalogKey, userId, project],
    ];
    await Promise.all([
      readFresh(),
      refreshConversationPages({
        cache,
        conversationSlugIds: [conversationSlugId],
        throwOnError: true,
      }),
      ...keys.map((queryKey) =>
        cache.invalidateQueries({ queryKey }, { throwOnError: true }),
      ),
    ]);
  }
  onDestroy(
    visit.registerPublished({
      section: "setup",
      method: () => "gathering",
      dirty: () => !!title || !!body || !!admission,
      disabled: () => disabled,
      discard,
      review,
      saved: refreshSetup,
    }),
  );
</script>

{#snippet details()}
  <PublishedActivityDetails
    title={name}
    {description}
    {disabled}
    ontitle={({ original, mine }: StagedValue<string>) => {
      title = stageValue({ original: title?.original ?? original, mine });
    }}
    ondescription={({ original, mine }: StagedValue<string>) => {
      body = stageValue({ original: body?.original ?? original, mine });
    }}
  />
{/snippet}

<div class="contents" {@attach toolbar.register({ details })}>
  <PublishedConversationHeading
    {background}
    analysisActive={false}
    kind="gathering"
    status={setup.isClosed ? "closed" : "open"}
    {conversationSlugId}
    projectSlugId={setup.projectSlugId}
    title={name}
    {description}
  />
  <DraftMethodGuide
    kind="gathering"
    selected={setup.gatheringMode}
    dir={getTextDirection()}
  />
</div>
<GatheringResponseFormatSummary fields={setup.responseFormat} />
<ActivityReadFeedback {query} message={m.conversation_settings_load_error()} />
{#if saved?.preModeration}
  <GatheringControls
    {amendment}
    {allowNewResponses}
    onallow={(mine: boolean) => {
      if (controlsDisabled || !amendment) return;
      admission = stageValue({
        original: admission?.original ?? setup.allowNewResponses,
        mine,
      });
    }}
    approval={participation.current?.preModeration
      ? participation.current.preModeration.override
      : saved.preModeration.override}
    projectDefault={saved.preModeration.projectDefault}
    onapproval={changeApproval}
    disabled={controlsDisabled}
    dir={getTextDirection()}
  />
{:else if query.data === "unavailable"}
  <p role="status">{m.participant_conversation_not_found()}</p>
{/if}
<PublishedActivityPreview
  {conversationSlugId}
  {userId}
  method="gathering"
  closed={setup.isClosed}
  baseline={{
    title: setup.conversationTitle,
    body: setup.conversationBody ?? "",
    sourceVersion: setup.sourceVersion,
    statements: [],
  }}
  settings={{
    title: name,
    description,
    participation: {
      kind: "gathering",
      gatheringMode: setup.gatheringMode,
      responseVisibility: setup.responseVisibility,
      allowNewResponses,
    },
  }}
  content={{ statements: [], format: setup.responseFormat }}
  {disabled}
/>
