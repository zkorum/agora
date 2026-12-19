<script lang="ts">
  import {
    createQuery,
    type CreateQueryResult,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import type { PostApiV1ConversationManagementModerationParticipantListResponse as RestrictionList } from "#lib/api/generated/types.gen.js";
  import {
    confirmParticipantModeration,
    moderationTargetChanged,
    type ParticipantModerationDecision as Decision,
    type ParticipantModerationLift as Lift,
    participantPreviewOptions,
    refreshParticipantModeration,
  } from "#lib/api/participant-moderation.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import Field from "$ui/shared/field.svelte";
  import Select from "$ui/shared/select.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import type { ModerationFeed } from "./moderation-feed.svelte.js";
  import { localizedOptions, moderationReasons } from "./opinion-moderation.js";
  import {
    type ModerationMethod,
    type ParticipantModerationTarget,
    restrictionLabel,
    scopeLabels,
  } from "./participant-moderation.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    feed,
    conversationSlugId,
    target,
    method,
    list,
    onclose,
  }: {
    feed: ModerationFeed;
    conversationSlugId: string;
    target: ParticipantModerationTarget;
    method: ModerationMethod;
    list: CreateQueryResult<RestrictionList>;
    onclose: () => void;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  const id = $props.id();
  const dir = $derived(getTextDirection());
  const lift = $derived(
    "restriction" in target ? target.restriction : undefined,
  );
  const currentRestriction = $derived(
    lift &&
      list.data?.restrictions.find(
        (row) => row.restrictionSlugId === lift.restrictionSlugId,
      ),
  );
  const canLift = $derived(
    !!lift &&
      list.isSuccess &&
      !list.isFetching &&
      currentRestriction?.username === lift.username &&
      session.username !== lift.username,
  );
  let open = $state(true);
  let busy = $state(false);
  let error = $state<"changed" | "failed">();
  let uncertain = $state.raw<Decision | Lift>();
  const locked = $derived(busy || !!uncertain);
  let scope = $state<Decision["scope"]>("activity");
  let futureChoice = $state.raw<Pick<Decision, "revision" | "restriction">>();
  let reason = $state<Decision["reason"]>();
  let explanation = $state("");
  let bulkRevision = $state<string>();
  const scopes = $derived(localizedOptions(scopeLabels));
  const reasons = $derived(localizedOptions(moderationReasons));
  const levels = $derived<Decision["restriction"][]>(
    scope === "activity" && method === "gathering"
      ? ["none", "contributions"]
      : ["none", "contributions", "all"],
  );
  const subject = $derived(
    "contributionSlugId" in target
      ? {
          conversationSlugId,
          contributionSlugId: target.contributionSlugId,
          scope,
        }
      : undefined,
  );
  function reportError(cause: unknown) {
    // Lift returns 409 for an obsolete restriction. Its 404 is an access
    // denial, whereas preview/apply can also lose just the contribution.
    if (
      !moderationTargetChanged(cause) ||
      (lift && hasHttpStatus(cause, 404))
    ) {
      feed.reportError(cause);
      return;
    }
    error = "changed";
    bulkRevision = undefined;
    futureChoice = undefined;
    void feed.showNew();
  }
  const query = createQuery(() =>
    participantPreviewOptions({
      scope: {
        client: session.client,
        conversationSlugId,
        getUserId: () => session.userId,
        onError: reportError,
      },
      body: subject,
    }),
  );
  let submitted = $state.raw<typeof query.data>();
  const preview = $derived(
    error === "changed"
      ? undefined
      : (submitted ??
          (!query.isError || isTransientReadFailure(query.error)
            ? query.data
            : undefined)),
  );
  const changed = $derived(
    !locked &&
      (error === "changed" ||
        (!!lift && list.isSuccess && !list.isFetching && !canLift)),
  );
  const moveAll = $derived(
    !!preview?.contributions.length && bulkRevision === preview.revision,
  );
  const future = $derived(
    futureChoice &&
      futureChoice.revision === preview?.revision &&
      !preview.activeRestriction
      ? futureChoice.restriction
      : "none",
  );
  const canApply = $derived(
    !!reason &&
      !!preview &&
      query.isSuccess &&
      !query.isFetching &&
      (moveAll || future !== "none") &&
      levels.includes(future),
  );
  function changeScope(value: Decision["scope"]) {
    if (scope === value) return;
    scope = value;
    futureChoice = undefined;
    bulkRevision = undefined;
    error = undefined;
  }
  function decision(): Decision | Lift | undefined {
    if (uncertain) return uncertain;
    if (changed) return;
    if (lift && canLift)
      return {
        conversationSlugId,
        decisionSlugId: crypto.randomUUID(),
        restrictionSlugId: lift.restrictionSlugId,
      };
    if (!subject || !canApply || !preview || !reason) return;
    return {
      ...subject,
      decisionSlugId: crypto.randomUUID(),
      revision: preview.revision,
      moveAll,
      restriction: future,
      reason,
      explanation: explanation.trim(),
    };
  }
  async function confirm(event: MouseEvent) {
    const { client, userId } = session;
    if (!client || !userId || busy || !open || feed.denied) return;
    if (changed) {
      if (lift || query.isFetching) return;
      const previous = subject;
      const button = event.currentTarget;
      const refreshed = await query.refetch({ cancelRefetch: false });
      if (
        controller.signal.aborted ||
        previous !== subject ||
        !refreshed.isSuccess
      )
        return;
      const focusReview = document.activeElement === button;
      error = undefined;
      if (focusReview) {
        await tick();
        document.getElementById(`${id}-review`)?.focus();
      }
      return;
    }
    const body = decision();
    if (!body) return;
    const { signal } = controller;
    const current = () =>
      !signal.aborted &&
      session.userId === userId &&
      !feed.denied &&
      conversationSlugId === body.conversationSlugId;
    submitted = preview;
    busy = true;
    error = undefined;
    try {
      const confirmed = await confirmParticipantModeration({
        client,
        signal,
        body,
        current,
        checkOnly: !!uncertain,
        onReadError: (cause) => {
          if (current()) feed.reportError(cause);
        },
      });
      if (!current()) return;
      if (!confirmed) {
        uncertain = body;
        return;
      }
      uncertain = undefined;
      open = false;
      refreshParticipantModeration({
        cache,
        userId,
        scope: lift?.scope ?? scope,
        body,
      });
      showSuccessToast({
        id: "participant-moderation",
        message: m.participant_moderation_saved(),
      });
    } catch (cause) {
      if (!current()) return;
      reportError(cause);
      if (!moderationTargetChanged(cause)) error = "failed";
    } finally {
      if (!uncertain) submitted = undefined;
      busy = false;
    }
  }
</script>

<EditorDialog
  bind:open
  {dir}
  {busy}
  dirty={!!uncertain ||
    !!reason ||
    !!explanation.trim() ||
    moveAll ||
    future !== "none"}
  title={lift
    ? m.participant_moderation_lift()
    : m.participant_moderation_title()}
  headingRole={lift ? "confirmation" : undefined}
  closeLabel={m.workspace_dialog_close()}
  rootProps={{
    onOpenChangeComplete: (next: boolean) => {
      if (!next) onclose();
    },
  }}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      feed.restoreFocus(target.opener);
    },
  }}
>
  <div class="grid min-w-0 gap-4 wrap-anywhere">
    {#if lift}
      <strong><bdi>{lift.username}</bdi></strong>
      <p
        >{scopeLabels[lift.scope]()} · {restrictionLabel({
          method,
          scope: lift.scope,
          restriction: lift.restriction,
        })}</p
      >
      {#if !changed}
        <p>{m.participant_moderation_lift_confirm()}</p>
        {#if !locked}<ActivityReadFeedback
            query={list}
            message={m.refresh_failed()}
          />{/if}
      {/if}
    {:else}
      {#if preview}<strong><bdi>{preview.username}</bdi></strong>{/if}
      <fieldset class="min-w-0">
        <legend class="mb-2 font-semibold"
          >{m.participant_moderation_scope()}</legend
        >
        <div class="grid grid-cols-2 gap-2">
          {#each scopes as option (option.value)}
            <SelectionCard
              compact
              mode="radio"
              name="{id}-scope"
              value={option.value}
              checked={scope === option.value}
              disabled={locked}
              onselect={changeScope}
            >
              {#snippet heading()}{option.label}{/snippet}
            </SelectionCard>
          {/each}
        </div>
      </fieldset>
      {#if !changed && !locked}
        <ActivityReadFeedback {query} message={m.refresh_failed()} />
      {/if}
      {#if preview}
        {@const count = preview.contributions.length}
        {@const revision = preview.revision}
        <section>
          <h3 id="{id}-review" tabindex="-1" class="font-semibold"
            >{m.participant_moderation_existing()}</h3
          >
          <CheckboxField
            label={m.participant_moderation_bulk()}
            disabled={locked || !count}
            bind:checked={
              () => moveAll,
              (next) => {
                bulkRevision = next ? revision : undefined;
              }
            }
          />
          <p class="text-sm text-ink-light"
            >{m.participant_moderation_count({
              count: formatExactAmount(count),
            })}</p
          >
          {#if count}
            {#key preview.revision}
              <Disclosure label={m.participant_moderation_review()}>
                <ul class="grid gap-2 text-sm">
                  {#each preview.contributions as row (row)}
                    <li
                      class="grid min-w-0 gap-1 rounded-lg bg-sky-lightest p-3"
                    >
                      <strong dir="auto">{row.conversationTitle}</strong>
                      <p dir="auto" class="whitespace-pre-wrap">{row.text}</p>
                    </li>
                  {/each}
                </ul>
              </Disclosure>
            {/key}
          {/if}
          {#if moveAll}<p class="mt-2 text-sm"
              >{m.participant_moderation_bulk_notice()}</p
            >{/if}
        </section>
        <fieldset class="min-w-0">
          <legend class="mb-2 font-semibold"
            >{m.participant_moderation_future()}</legend
          >
          <div class="grid gap-2">
            {#each preview.activeRestriction ? [preview.activeRestriction] : levels as level (level)}
              <SelectionCard
                compact
                mode="radio"
                name="{id}-future"
                value={level}
                checked={(preview.activeRestriction ?? future) === level}
                disabled={locked || !!preview.activeRestriction}
                onselect={() => {
                  futureChoice = { revision, restriction: level };
                }}
              >
                {#snippet heading()}{restrictionLabel({
                    method,
                    scope,
                    restriction: level,
                  })}{/snippet}
              </SelectionCard>
            {/each}
          </div>
          {#if scope === "project" || method !== "gathering"}
            <p class="mt-2 text-sm text-ink-light"
              >{m.participant_moderation_preserve()}</p
            >
          {/if}
        </fieldset>
      {/if}
      <Select
        type="single"
        {dir}
        variant="field"
        label={m.opinion_feed_reason()}
        placeholder={m.opinion_feed_reason()}
        items={reasons}
        disabled={locked}
        rootProps={{ required: true }}
        bind:value={reason}
      />
      <Field
        label={m.opinion_feed_explanation()}
        multiline
        readonly={locked}
        bind:value={explanation}
        textareaProps={{
          maxlength: 900,
          rows: 2,
          dir: "auto",
          class: "min-h-18",
        }}
      />
    {/if}
    {#if uncertain}
      <p role="status">{m.settings_change_unconfirmed()}</p>
    {:else if changed}
      <p role="alert">{m.participant_moderation_changed()}</p>
      {#if !lift && query.isError && !moderationTargetChanged(query.error)}
        <p role="status">{m.refresh_failed()}</p>
      {/if}
    {:else if error === "failed"}
      <p role="alert">{m.authoring_action_failed()}</p>
    {/if}
  </div>
  {#snippet footer(close)}
    <Button size="control" variant="neutral" disabled={busy} onclick={close}
      >{m.project_create_cancel()}</Button
    >
    {#if !lift || !changed}
      <Button
        size="control"
        variant="solid"
        loading={busy || (changed && query.isFetching)}
        disabled={!busy &&
          !changed &&
          !uncertain &&
          !(lift ? canLift : canApply)}
        onclick={confirm}
      >
        {changed
          ? m.refresh()
          : uncertain
            ? m.project_create_check_again()
            : lift
              ? m.participant_moderation_lift()
              : m.auth_confirm()}
      </Button>
    {/if}
  {/snippet}
</EditorDialog>
