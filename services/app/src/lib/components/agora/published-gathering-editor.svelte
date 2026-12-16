<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import {
    publicGatheringFormatKey,
    publicGatheringResponsesKey,
  } from "#lib/api/gathering-participant-read.js";
  import { linkedSourceCatalogKey } from "#lib/api/linked-draft.js";
  import { projectManagementNavigationKey } from "#lib/api/project-management-cache.js";
  import { projectManagementOverviewKey } from "#lib/api/project-management-overview.js";
  import {
    managedGatheringResponsesKey,
    managedGatheringSeedOptions,
    type PublishedGatheringSetup,
  } from "#lib/api/published-gathering.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type { PublishedReview } from "$logic/agora/published-activity-review.js";
  import GatheringResponseFormatSummary from "$ui/agora/gathering-response-format-summary.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import DraftMethodGuide from "./draft-method-guide.svelte";
  import { getManagementToolbar } from "./management-toolbar.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityDetails from "./published-activity-details.svelte";
  import PublishedActivityPreview from "./published-activity-preview.svelte";
  import PublishedConversationHeading from "./published-conversation-heading.svelte";
  import {
    type GatheringSeedEdit,
    type ReviewedSeed,
    reviewPublishedGathering,
    seedChange,
    type StagedValue,
    stageValue,
  } from "./published-gathering-review.js";
  import PublishedGatheringSeeds from "./published-gathering-seeds.svelte";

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
  let seeds = $state.raw<GatheringSeedEdit[]>([]);
  let seedOpen = $state(false);
  const disabled = $derived(visit.publishedBusy || !active());
  const name = $derived(title?.mine ?? setup.conversationTitle);
  const description = $derived(body?.mine ?? setup.conversationBody ?? "");
  const allowNewResponses = $derived(
    admission?.mine ?? setup.allowNewResponses,
  );
  const seedChanges = $derived(
    seeds.map((edit) => ({ conversationSlugId, ...seedChange(edit) })),
  );

  function stageSeed(next: GatheringSeedEdit) {
    if (disabled) return;
    seeds = seeds.some((row) => row.responseSlugId === next.responseSlugId)
      ? seeds.map((row) =>
          row.responseSlugId === next.responseSlugId ? next : row,
        )
      : [...seeds, next];
  }
  function undoSeed(responseSlugId: string) {
    seeds = seeds.filter((row) => row.responseSlugId !== responseSlugId);
  }
  function undo(key: string) {
    if (!active()) return;
    if (key === "title") title = undefined;
    else if (key === "body") body = undefined;
    else if (key === "admission") admission = undefined;
    else if (key.startsWith("seed:")) undoSeed(key.slice("seed:".length));
  }
  function discard() {
    title = undefined;
    body = undefined;
    admission = undefined;
    seeds = [];
  }

  async function review(): Promise<PublishedReview> {
    const client = session.client;
    if (!client || !active()) throw new SessionChangedError();
    const snapshot = { title, body, admission, seeds };
    const current = await readFresh();
    if (!current || !active() || current.projectSlugId !== setup.projectSlugId)
      return {
        kind: "blocked",
        message: m.participant_conversation_not_found(),
      };
    const reviewed: ReviewedSeed[] = [];
    // A paged list can't prove that an off-page seed is unchanged or removed.
    // Bound the concurrent signed reads and keep the review order stable.
    const batchSize = 4;
    for (let i = 0; i < snapshot.seeds.length; i += batchSize) {
      const batch = await Promise.all(
        snapshot.seeds.slice(i, i + batchSize).map(async (staged) => {
          const read = await cache.query({
            ...managedGatheringSeedOptions({
              client,
              getUserId: () => session.userId,
              conversationSlugId,
              locale: getDisplayLocale(),
              onSessionError: session.reportSessionError,
              responseSlugId: staged.responseSlugId,
            }),
            gcTime: 0,
          });
          if (!active()) throw new SessionChangedError();
          return { staged, read };
        }),
      );
      for (const { staged, read } of batch) {
        if (read.kind === "unavailable")
          return {
            kind: "blocked",
            message: m.published_comparison_stale_edit(),
          };
        reviewed.push({ staged, read });
      }
    }
    return reviewPublishedGathering({
      ...snapshot,
      current,
      seeds: reviewed,
      undo,
    });
  }
  async function saved() {
    if (!active()) return;
    const project = setup.projectSlugId;
    const keys = [
      [managedGatheringResponsesKey, userId, conversationSlugId],
      [publicGatheringFormatKey, conversationSlugId],
      [publicGatheringResponsesKey, conversationSlugId],
      ["conversation-page", conversationSlugId],
      ["published-preview-content", conversationSlugId],
      ["published-preview-analysis", conversationSlugId],
      [projectManagementOverviewKey, userId, project],
      [projectManagementNavigationKey, userId, project],
      [linkedSourceCatalogKey, userId, project],
    ];
    await Promise.all([
      readFresh(),
      ...keys.map((queryKey) =>
        cache.invalidateQueries({ queryKey }, { throwOnError: true }),
      ),
    ]);
  }
  onDestroy(
    visit.registerPublished({
      section: "setup",
      method: () => "gathering",
      dirty: () => !!title || !!body || !!admission || seeds.length > 0,
      disabled: () => disabled || seedOpen,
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
<PublishedGatheringSeeds
  {conversationSlugId}
  {setup}
  staged={seeds}
  {disabled}
  bind:open={seedOpen}
  onstage={stageSeed}
  onundo={undoSeed}
>
  <SettingRow
    title={m.conversation_settings_allow_responses()}
    description={m.conversation_settings_participant_submissions_help()}
    icon="message"
    {disabled}
    bind:checked={
      () => allowNewResponses,
      (mine: boolean) => {
        admission = stageValue({
          original: admission?.original ?? setup.allowNewResponses,
          mine,
        });
      }
    }
  />
</PublishedGatheringSeeds>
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
  content={{ statements: [], responses: [], format: setup.responseFormat }}
  {seedChanges}
  disabled={disabled || seedOpen}
/>
