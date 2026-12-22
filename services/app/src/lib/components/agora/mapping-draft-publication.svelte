<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { httpStatus } from "#lib/api/api-request-error.js";
  import {
    type ComparisonDraftResolution,
    publishComparisonDraft,
  } from "#lib/api/comparison-draft.js";
  import { apiLanguageHeaders } from "#lib/api/create-api-client.js";
  import {
    clearUnavailableDraftReads,
    mappingDraftPreviewKey,
    refreshDraftOverview,
  } from "#lib/api/draft-cache.js";
  import {
    gatheringDraftKey,
    gatheringDraftQuery,
    type GatheringDraftResolution,
    publishGatheringDraft,
  } from "#lib/api/gathering-draft.js";
  import { linkedDraftReviewKey } from "#lib/api/linked-draft.js";
  import {
    mappingDraftKey,
    mappingDraftQuery,
  } from "#lib/api/mapping-draft.js";
  import {
    type MappingDraftResolution,
    publishMappingDraft,
  } from "#lib/api/mapping-draft-publication.js";
  import {
    prioritizingDraftKey,
    prioritizingDraftQuery,
  } from "#lib/api/prioritizing-draft.js";
  import { projectManagementQueryKey } from "#lib/api/project-management-query.js";
  import { publishQvDraft, type QvDraftResolution } from "#lib/api/qv-draft.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { navigating } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Select from "$ui/shared/select.svelte";

  import {
    getActivityPreviewVisit,
    hasActivityPreviewVisit,
  } from "./activity-preview-visit.svelte.js";
  import EditorDialog from "./editor-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  type Resolution =
    | MappingDraftResolution
    | GatheringDraftResolution
    | QvDraftResolution
    | ComparisonDraftResolution;
  type Draft = Extract<Resolution, { kind: "draft" }>;
  let {
    result,
    disabled,
    method = "mapping",
  }: {
    result: Draft;
    disabled: boolean;
    method?: "mapping" | "gathering" | "qv" | "comparisons";
  } = $props();
  let target = $state.raw<{
    draftSlugId: string;
    projectSlugId: string;
    revision: number;
  }>();
  const draftKey = $derived(
    method === "gathering"
      ? gatheringDraftKey
      : method === "mapping"
        ? mappingDraftKey
        : prioritizingDraftKey,
  );
  const title = $derived(
    "change" in result.draft
      ? result.draft.change.conversationTitle
      : result.draft.conversationTitle,
  );
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const checkId = $props.id();
  let open = $state(false);
  let stage = $state<
    | "review"
    | "publishing"
    | "checking"
    | "unknown"
    | "still-draft"
    | "rejected"
  >("review");
  const staleReview = $derived(
    stage === "review" &&
      (target?.draftSlugId !== result.draft.draftSlugId ||
        target.revision !== result.draft.revision),
  );
  let reason = $state("");
  let owner = $state<string>();
  let opener = $state<HTMLButtonElement | HTMLAnchorElement | null>(null);
  const preview = hasActivityPreviewVisit()
    ? getActivityPreviewVisit()
    : undefined;
  if (preview)
    onDestroy(
      preview.registerPublication({
        opener: publicationOpener,
        busy: () => open && (stage === "publishing" || stage === "checking"),
      }),
    );
  let visit = 0;
  onDestroy(() => {
    visit++;
  });
  const owners = $derived(result.publicationOwners ?? []);
  const ownerAvailable = $derived(
    owners.some(({ organizationSlugId }) => organizationSlugId === owner),
  );
  function show() {
    if (
      open ||
      navigating.type ||
      preview?.dirty ||
      preview?.draftBusy ||
      (disabled && stage !== "unknown")
    )
      return;
    if (stage !== "unknown") {
      const { draftSlugId, projectSlugId, revision } = result.draft;
      target = { draftSlugId, projectSlugId, revision };
      owner =
        result.publicationOwners?.length === 1
          ? result.publicationOwners[0]?.organizationSlugId
          : undefined;
      stage = "review";
    }
    open = true;
    if (stage === "unknown") void check();
  }
  function close(next: boolean) {
    if (!next) {
      visit++;
      if (stage === "checking") stage = "unknown";
    }
    open = next;
  }
  function active(attempt: number, userId: string) {
    return (
      visit === attempt && open && session.userId === userId && !navigating.type
    );
  }
  async function accept(
    outcome: Exclude<Resolution, { kind: "draft" }>,
    userId: string,
    attempt: number,
  ) {
    if (!target || !active(attempt, userId)) return;
    const { draftSlugId, projectSlugId } = target;
    const drafts = { queryKey: [draftKey, userId, draftSlugId] };
    await cache.cancelQueries(drafts);
    if (!active(attempt, userId)) return;
    if (method === "mapping")
      clearUnavailableDraftReads({
        cache,
        filters: { queryKey: mappingDraftPreviewKey({ userId, draftSlugId }) },
      });
    if (outcome.kind === "published") {
      refreshDraftOverview({ cache, userId, projectSlugId });
      void cache.invalidateQueries({
        queryKey: projectManagementQueryKey(userId),
      });
    }
    // Release the header's busy guard before the editor replaces the bookmark.
    open = false;
    cache.setQueriesData<Resolution>(drafts, outcome);
  }
  async function check() {
    const userId = session.userId;
    if (!userId || !target || !open || stage === "checking") return;
    const attempt = ++visit;
    stage = "checking";
    const scope = {
      client: session.client,
      getUserId: () => session.userId,
      locale: getDisplayLocale(),
      draftSlugId: target.draftSlugId,
      onSessionError: session.reportSessionError,
    };
    try {
      // This fresh check must not join an editor read that began before the
      // write, or navigate after the facilitator dismisses the dialog.
      const readOutcome = <T,>(
        options: { queryKey: readonly unknown[] } & T,
      ) => ({
        ...options,
        queryKey: [
          ...options.queryKey,
          "publication-check",
          checkId,
          String(attempt),
        ],
        gcTime: 0,
      });
      const outcome =
        method === "comparisons" || method === "qv"
          ? await cache.query(
              readOutcome(prioritizingDraftQuery({ scope, initial: method })),
            )
          : method === "gathering"
            ? await cache.query(readOutcome(gatheringDraftQuery(scope)))
            : await cache.query(
                readOutcome(
                  mappingDraftQuery({
                    ...scope,
                    sharePublishedOutcome: false,
                  }),
                ),
              );
      if (!active(attempt, userId)) return;
      if (outcome.kind === "draft") {
        stage = "still-draft";
        const language = apiLanguageHeaders(scope.locale)["Accept-Language"];
        cache.setQueryData<Resolution>(
          [draftKey, userId, scope.draftSlugId, language],
          (current) =>
            current?.kind === "draft" &&
            current.draft.revision <= outcome.draft.revision
              ? outcome
              : current,
        );
      } else {
        await accept(outcome, userId, attempt);
      }
    } catch {
      if (active(attempt, userId)) stage = "unknown";
    }
  }
  async function publish() {
    const client = session.client;
    const userId = session.userId;
    if (
      !client ||
      !userId ||
      !target ||
      !owner ||
      disabled ||
      preview?.dirty ||
      !open ||
      navigating.type ||
      staleReview ||
      !ownerAvailable ||
      stage !== "review"
    )
      return;
    const attempt = ++visit;
    stage = "publishing";
    try {
      const publishDraft =
        method === "comparisons"
          ? publishComparisonDraft
          : method === "qv"
            ? publishQvDraft
            : method === "gathering"
              ? publishGatheringDraft
              : publishMappingDraft;
      const data = await publishDraft({
        client,
        body: {
          draftSlugId: target.draftSlugId,
          organizationSlugId: owner,
          expectedRevision: target.revision,
        },
      });
      if (!active(attempt, userId)) return;
      if (data.kind === "published") {
        await accept(data, userId, attempt);
        return;
      }
      if (data.kind === "unconfirmed") {
        await check();
        return;
      }
      const { failure } = data;
      switch (failure.target) {
        case "seed_opinion":
          reason = m.mapping_publish_seed_error({ number: failure.index + 1 });
          break;
        case "project":
          reason = m.mapping_publish_owner_error();
          break;
        case "conversation_body":
          reason = m.authoring_item_too_large();
          break;
        case "draft":
          reason = failure.fields.includes(
            "conversationEmailUpdateEnabledOverride",
          )
            ? m.email_updates_require_verification()
            : m.authoring_check_content();
          break;
      }
      stage = "rejected";
    } catch (error) {
      if (!active(attempt, userId)) return;
      session.reportSessionError(error);
      const status = httpStatus(error);
      if (status === 401 || status === 404) {
        await accept({ kind: "unavailable" }, userId, attempt);
        return;
      }
      reason =
        status === 409
          ? m.mapping_publish_conflict()
          : status === 403 && method !== "qv"
            ? m.mapping_publish_owner_error()
            : m.authoring_action_failed();
      stage = "rejected";
      void cache.invalidateQueries({
        queryKey: [draftKey, userId, target.draftSlugId],
      });
      void cache.invalidateQueries({
        queryKey: [linkedDraftReviewKey, userId, target.draftSlugId],
      });
    }
  }
</script>

{#snippet publicationOpener()}
  <Button
    bind:ref={opener}
    class="min-w-0 justify-self-start"
    size="control"
    variant="solid"
    aria-haspopup="dialog"
    disabled={(disabled && stage !== "unknown") || preview?.draftBusy}
    onclick={show}
  >
    <span class="wrap-anywhere whitespace-normal">
      {stage === "unknown"
        ? m.project_create_check_again()
        : m.project_workspace_publish_tab()}
    </span>
  </Button>
{/snippet}
{#if !preview}
  {@render publicationOpener()}
{/if}
<EditorDialog
  bind:open={() => open, close}
  dirty={false}
  busy={stage === "publishing"}
  guardNavigation={false}
  dir={getTextDirection()}
  headingRole="confirmation"
  title={m.authoring_create()}
  description={m.authoring_create_help()}
  closeLabel={m.workspace_dialog_close()}
  {footer}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      if (opener?.isConnected) {
        event.preventDefault();
        opener.focus();
      }
    },
  }}
>
  <div class="grid gap-3">
    <strong dir="auto">{title}</strong>
    {#if stage === "review" && !staleReview && (owners.length > 1 || !ownerAvailable)}
      <Select
        type="single"
        bind:value={owner}
        label={m.mapping_publish_owner()}
        placeholder={m.mapping_publish_owner()}
        items={owners.map((o) => ({
          value: o.organizationSlugId,
          label: o.name,
        }))}
        dir={getTextDirection()}
      />
    {/if}
    <p role="status"
      >{stage === "checking"
        ? m.mapping_publish_checking()
        : stage === "unknown"
          ? m.mapping_publish_unknown()
          : stage === "still-draft"
            ? m.mapping_publish_still_draft()
            : stage === "rejected"
              ? reason
              : staleReview
                ? m.mapping_publish_conflict()
                : ""}</p
    >
  </div>
</EditorDialog>
{#snippet footer(requestClose: () => void)}
  <Button
    variant="neutral"
    disabled={stage === "publishing"}
    onclick={requestClose}
  >
    {stage === "review" && !staleReview
      ? m.project_create_cancel()
      : staleReview || stage === "still-draft" || stage === "rejected"
        ? m.mapping_publish_back()
        : m.workspace_dialog_close()}
  </Button>
  {#if !staleReview && stage !== "still-draft" && stage !== "rejected"}
    <Button
      variant="solid"
      class={stage === "checking" || stage === "unknown" ? "min-w-36" : ""}
      loading={stage === "publishing" || stage === "checking"}
      disabled={stage === "review" && (!ownerAvailable || disabled)}
      onclick={stage === "unknown" ? check : publish}
    >
      {stage === "publishing"
        ? m.mapping_publish_pending()
        : stage === "checking"
          ? m.mapping_publish_check_pending()
          : stage === "unknown"
            ? m.project_create_check_again()
            : m.authoring_create()}
    </Button>
  {/if}
{/snippet}
