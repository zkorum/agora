<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet } from "svelte";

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
  import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
  import type { PublishedReview } from "$logic/agora/published-activity-review.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import GatheringResponseFormatSummary from "$ui/agora/gathering-response-format-summary.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import {
    MAX_LENGTH_CONVERSATION_BODY,
    MAX_LENGTH_CONVERSATION_TITLE,
  } from "../../../../../shared/src/shared.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import EditorDialog from "./editor-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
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
    setup,
    readFresh,
    children,
  }: {
    userId: string;
    conversationSlugId: string;
    setup: PublishedGatheringSetup;
    readFresh: () => Promise<PublishedGatheringSetup | undefined>;
    children: Snippet;
  } = $props();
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
  let detailsOpen = $state(false);
  const disabled = $derived(visit.publishedBusy || !active());
  const name = $derived(title?.mine ?? setup.conversationTitle);
  const description = $derived(body?.mine ?? setup.conversationBody ?? "");
  const allowNewResponses = $derived(
    admission?.mine ?? setup.allowNewResponses,
  );
  const seedChanges = $derived(
    seeds.map((edit) => ({ conversationSlugId, ...seedChange(edit) })),
  );

  let opening = $state.raw<{ title: string; body: string }>({
    title: "",
    body: "",
  });
  let nextTitle = $state("");
  let nextBody = $state("");
  const bodyStatus = $derived(getProjectBodyStatus(nextBody));
  const invalid = $derived(
    !nextTitle.trim() ||
      nextTitle.trim().length > MAX_LENGTH_CONVERSATION_TITLE ||
      !!bodyStatus.failure,
  );
  function showDetails() {
    opening = { title: name, body: description };
    nextTitle = name;
    nextBody = description;
    detailsOpen = true;
  }
  function stageDetails() {
    if (disabled || invalid) return;
    if (nextTitle !== opening.title)
      title = stageValue({
        original: title?.original ?? opening.title,
        mine: nextTitle.trim(),
      });
    if (nextBody !== opening.body)
      body = stageValue({
        original: body?.original ?? opening.body,
        mine: bodyStatus.html,
      });
    detailsOpen = false;
  }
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
    if (
      !current ||
      !active() ||
      current.projectManagementSlugId !== setup.projectManagementSlugId
    )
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
    const project = setup.projectManagementSlugId;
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
      disabled: () => disabled || seedOpen || detailsOpen,
      discard,
      review,
      saved,
    }),
  );
</script>

<PublishedConversationHeading
  analysisActive={false}
  {conversationSlugId}
  projectManagementSlugId={setup.projectManagementSlugId}
  title={name}
  {description}
/>
{@render children()}
<Button
  class="justify-self-start"
  variant="neutral"
  aria-haspopup="dialog"
  {disabled}
  onclick={showDetails}>{m.conversation_settings_details()}</Button
>
<EditorDialog
  bind:open={detailsOpen}
  dirty={nextTitle !== opening.title || nextBody !== opening.body}
  dir={getTextDirection()}
  title={m.conversation_settings_details()}
  closeLabel={m.workspace_dialog_close()}
>
  <div class="grid gap-3">
    <Field
      label={m.conversation_settings_name()}
      bind:value={nextTitle}
      readonly={disabled}
      inputProps={{ maxlength: MAX_LENGTH_CONVERSATION_TITLE, required: true }}
    />
    <RichTextEditor
      label={m.conversation_settings_description()}
      value={nextBody}
      onValueChange={(value: string) => {
        nextBody = value;
      }}
      {disabled}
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
  </div>
  {#snippet footer(close: () => void)}
    <Button variant="neutral" onclick={close}
      >{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      disabled={disabled || invalid}
      onclick={stageDetails}>{m.authoring_done()}</Button
    >
  {/snippet}
</EditorDialog>
<GatheringResponseFormatSummary fields={setup.responseFormat} />
<SettingRow
  title={m.conversation_settings_allow_responses()}
  description={m.conversation_settings_participant_submissions_help()}
  icon="plus"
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
<PublishedGatheringSeeds
  {conversationSlugId}
  {setup}
  staged={seeds}
  {disabled}
  bind:open={seedOpen}
  onstage={stageSeed}
  onundo={undoSeed}
/>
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
  disabled={disabled || detailsOpen || seedOpen}
/>
