<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, onMount, untrack } from "svelte";

  import { refreshAfterSourceClose } from "#lib/api/activity-report-cache.js";
  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { refreshDraftOverview } from "#lib/api/draft-cache.js";
  import { linkedSourceCatalogOptions } from "#lib/api/linked-draft.js";
  import { managementConversationMethodOptions } from "#lib/api/management-conversation-method.js";
  import {
    confirmPublishedActivitySave,
    type PublishedReceipt,
  } from "#lib/api/published-activity-save.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    combinePublishedReviews,
    type PublishedContributor,
    type PublishedReview,
    removesPublishedStatements,
  } from "$logic/agora/published-activity-review.js";
  import type { EditChoice } from "$logic/shared/compare-edit.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import CloseActivityRows from "./close-activity-rows.svelte";
  import { createCloseActivitySelection } from "./close-activity-selection.svelte.js";
  import EditConflictDialog from "./edit-conflict-dialog.svelte";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import { getManagementToolbar } from "./management-toolbar.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { publishedRepair } from "./published-contributions.js";
  import SurveyImpactDialog from "./survey-impact-dialog.svelte";

  let { conversationSlugId }: { conversationSlugId: string } = $props();
  const cache = useQueryClient();
  const session = getProjectManagementSession();
  const toolbar = getManagementToolbar();
  const visit = getActivityPreviewVisit();
  const opening = untrack(() => visit.publishedReview);
  const lifetime = new AbortController();
  const active = () =>
    !lifetime.signal.aborted && !!opening && opening === visit.publishedReview;
  const register = getEditorRegistration();
  let result = $state.raw<
    PublishedReview | ({ kind: "repair" } & ReturnType<typeof publishedRepair>)
  >();
  const groups = $derived.by(() => {
    if (result?.kind !== "ready") return [];
    const { summary } = result;
    return [
      {
        label: m.draft_preview_setup(),
        items: summary.filter((item) => item.section === "setup"),
      },
      {
        label: m.project_detail_participation(),
        items: summary.filter((item) => item.section === "participation"),
      },
      {
        label: m.activity_survey_title(),
        items: summary.filter((item) => item.section === "survey"),
      },
      {
        label: m.draft_preview_analysis(),
        items: summary.filter((item) => item.section === "visibility"),
      },
    ].filter((group) => group.items.length);
  });
  let busy = $state(false);
  let confirming = $state(false);
  const impact = $derived(
    result?.kind === "ready" ? result.surveyImpact : undefined,
  );
  let receipt = $state.raw<PublishedReceipt>();
  let abandoning = $state(false);
  let pendingRefresh: readonly PublishedContributor[] = [];
  let saveConfirmed = false;
  const selection = createCloseActivitySelection();
  let offeredId: string | undefined;
  let offer = $state.raw<Awaited<ReturnType<typeof reviewSource>>>();
  const selectedSource = $derived(
    offer && selection.includes(offer.source.id) ? offer.source : undefined,
  );

  function close() {
    if (!active() || busy) return;
    if (confirming) confirming = false;
    else if (abandoning) abandoning = false;
    else if (receipt) abandoning = true;
    else visit.closeReview();
  }
  onMount(() => {
    void review();
    return register?.({ needsDecision: () => true, requestClose: close });
  });
  onDestroy(() => {
    lifetime.abort();
  });

  function fail(error: unknown) {
    if (!active()) return;
    session.reportSessionError(error);
    result = {
      kind: "blocked",
      message: hasHttpStatus(error, 409)
        ? m.published_comparison_stale_edit()
        : m.authoring_action_failed(),
    };
  }

  // A refresh failure is not a failed save. Only repeat failed reads.
  async function refresh() {
    if (!active()) return;
    busy = true;
    const refreshed = await Promise.allSettled(
      pendingRefresh.map(async (part) => part.saved()),
    );
    if (!active()) return;
    busy = false;
    pendingRefresh = pendingRefresh.filter(
      (_, index) => refreshed[index]?.status === "rejected",
    );
    if (pendingRefresh.length) return;
    visit.closeReview();
    visit.requestFocus(visit.available ? "preview" : "settings");
    if (saveConfirmed) {
      showSuccessToast({
        id: "published-activity-saved",
        message: m.published_mapping_changes_saved(),
      });
    }
  }

  async function finish() {
    if (!opening || !active()) return;
    pendingRefresh = opening.parts.filter((part) => part.dirty());
    const preferences =
      result?.kind === "ready"
        ? result.change.participation?.preferences?.changes
        : undefined;
    const setupChanged = pendingRefresh.some(
      (part) => part.section === "setup",
    );
    const visibilityChanged =
      preferences?.isIndexed !== undefined ||
      preferences?.shareWhenClosed !== undefined;
    const { userId } = session;
    const closedSource = saveConfirmed ? selectedSource : undefined;
    if (closedSource && offer && userId) {
      refreshAfterSourceClose({
        cache,
        userId,
        projectSlugId: offer.projectSlugId,
        source: closedSource,
      });
    } else if (visibilityChanged && !setupChanged) {
      const { projectSlugId } = toolbar;
      if (projectSlugId && userId)
        refreshDraftOverview({ cache, userId, projectSlugId });
    }
    if (setupChanged || visibilityChanged || closedSource)
      void cache.invalidateQueries({ queryKey: ["participant-project-page"] });
    result = { kind: "satisfied" };
    for (const part of pendingRefresh) part.discard();
    await refresh();
  }

  async function reviewSource() {
    const { projectSlugId } = toolbar;
    if (projectSlugId) {
      const catalog = linkedSourceCatalogOptions({
        client: session.client,
        getUserId: () => session.userId,
        onSessionError: session.reportSessionError,
        locale: getDisplayLocale(),
        projectSlugId,
      });
      const current = cache
        .getQueryData(catalog.queryKey)
        ?.find(({ id }) => id === conversationSlugId);
      if (current && !current.linkedConversation) return;
    }
    const resolved = await recheckManagement("review-source");
    if (resolved?.closableSource)
      return {
        projectSlugId: resolved.projectSlugId,
        source: resolved.closableSource,
      };
  }

  async function review() {
    if (!opening || !active() || busy || receipt) return;
    busy = true;
    if (result?.kind !== "blocked") result = undefined;
    try {
      const parts = opening.parts.filter((part) => part.dirty());
      const [sections, source] = await Promise.all([
        Promise.all(
          parts.map(async (part) => ({
            section: part.section,
            review: await part.review(),
          })),
        ),
        parts.length ? reviewSource() : undefined,
      ]);
      if (!active()) return;
      offer = source;
      if (offer && offeredId !== offer.source.id) {
        offeredId = offer.source.id;
        selection.reset([offer.source.id]);
      }
      result = combinePublishedReviews(sections);
      if (result.kind === "satisfied") await finish();
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  async function recheckManagement(purpose: "review-source" | "save-access") {
    if (!active() || !session.userId || !session.client) return;
    const options = managementConversationMethodOptions({
      client: session.client,
      getUserId: () => (active() ? session.userId : undefined),
      body: { conversationSlugId, section: "setup" },
      onSessionError: session.reportSessionError,
    });
    const queryKey = [...options.queryKey, purpose];
    const cancel = () => void cache.cancelQueries({ queryKey, exact: true });
    lifetime.signal.addEventListener("abort", cancel);
    try {
      const resolved = await cache.query({
        ...options,
        queryKey,
        select: undefined,
        gcTime: 0,
      });
      if (resolved !== "unavailable") return resolved;
      if (active()) {
        visit.discard();
        visit.closeReview();
      }
    } catch (error) {
      if (purpose === "review-source") throw error;
    } finally {
      lifetime.signal.removeEventListener("abort", cancel);
    }
  }

  function requestSave(event: MouseEvent) {
    if (!active() || busy || confirming) return;
    if (
      !receipt &&
      (impact?.required.length || impact?.clearedWriteIns.length)
    ) {
      if (event.currentTarget instanceof HTMLButtonElement)
        event.currentTarget.focus({ preventScroll: true });
      confirming = true;
    } else void submit();
  }

  async function submit() {
    const client = session.client;
    if (!opening || !active() || !client || busy || result?.kind !== "ready")
      return;
    const changes = receipt
      ? undefined
      : {
          method: opening.method,
          ...result.change,
          ...(selectedSource && {
            closeSourceConversationSlugId: selectedSource.id,
          }),
        };
    let staleSurvey = false;
    busy = true;
    try {
      const target = receipt ?? {
        conversationSlugId,
        saveId: crypto.randomUUID(),
      };
      let receiptError: unknown;
      const saved = await confirmPublishedActivitySave({
        client,
        signal: lifetime.signal,
        receipt: target,
        changes,
        onReadError(error) {
          receiptError = error;
          if (active()) session.reportSessionError(error);
        },
      });
      if (!active()) return;
      if (!saved) {
        receipt = target;
        if (hasHttpStatus(receiptError, [401, 403, 404]))
          await recheckManagement("save-access");
        return;
      }
      receipt = undefined;
      saveConfirmed = true;
      await finish();
    } catch (error) {
      if (active() && hasHttpStatus(error, 422)) {
        result = {
          kind: "repair",
          ...publishedRepair({
            conversationSlugId,
            method: opening.method,
            cache,
            session,
          }),
        };
        return;
      }
      if (hasHttpStatus(error, [403, 404]))
        await recheckManagement("save-access");
      staleSurvey = !!changes?.survey && hasHttpStatus(error, 409);
      fail(error);
    } finally {
      confirming = false;
      busy = false;
    }
    if (staleSurvey) await review();
  }
</script>

{#if abandoning}
  <EditorDecisionDialog
    mode="discard"
    dir={getTextDirection()}
    discardDescription={m.published_activity_review_stop_checking()}
    oncancel={close}
    onresolve={() => {
      visit.discard();
      visit.closeReview();
      visit.requestFocus(visit.available ? "preview" : "settings");
    }}
  />
{:else if result?.kind === "conflict"}
  <EditConflictDialog
    conflicts={result.conflicts}
    oncancel={close}
    onresolve={async (choices: ReadonlyMap<string, EditChoice>) => {
      if (!active() || busy || result?.kind !== "conflict") return;
      try {
        result = result.resolve(choices);
        if (result.kind === "satisfied") await finish();
      } catch (error) {
        fail(error);
      } finally {
        busy = false;
      }
    }}
  >
    {#snippet renderValue(value: string)}
      <p class="wrap-anywhere whitespace-pre-wrap">
        <bdi>{value || m.editor_conflict_empty()}</bdi>
      </p>
    {/snippet}
  </EditConflictDialog>
{:else}
  <Dialog
    bind:open={
      () => true,
      (next) => {
        if (!next) close();
      }
    }
    closeDisabled={busy}
    dir={getTextDirection()}
    title={m.activity_edit_review_title()}
    closeLabel={m.workspace_dialog_close()}
    footerInset="action"
  >
    <SurveyImpactDialog
      scope={impact?.affectsVotes ? "activity" : "gathering"}
      impact={confirming ? impact : undefined}
      pending={busy}
      disabled={!session.client}
      oncancel={() => (confirming = false)}
      onconfirm={submit}
    />
    {#if result?.kind === "ready"}
      {#if receipt}
        <p role="alert">{m.published_comparison_save_unconfirmed()}</p>
      {:else if removesPublishedStatements(result.change)}
        <p role="alert" class="font-medium text-red-darkest">
          {m.statement_removal_published()}
        </p>
      {/if}
      <div class="grid min-w-0 gap-5">
        {#each groups as group (group.label)}
          <section class="grid min-w-0 gap-2">
            <h3 class="text-sm font-semibold text-primary-dark"
              >{group.label}</h3
            >
            <ul
              class="
                divide-y divide-sky-lighter rounded-xl border border-sky-lighter
                px-4
              "
            >
              {#each group.items as item (item.key)}
                <li class="grid min-w-0 gap-2 py-3 wrap-anywhere">
                  <div
                    class="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span class="font-semibold">{item.label}</span>
                    {#if !receipt}
                      <Button
                        variant="quiet"
                        size="sm"
                        disabled={busy}
                        aria-label={`${m.published_activity_review_undo()} · ${item.label}`}
                        onclick={() => {
                          if (busy || receipt || !active()) return;
                          item.undo();
                          void review();
                        }}
                        ><span
                          class="
                            icon-[lucide--undo-2] size-4
                            rtl:-scale-x-100
                          "
                          aria-hidden="true"
                        ></span>{m.published_activity_review_undo()}</Button
                      >
                    {/if}
                  </div>
                  <dl
                    class="
                      grid gap-2 text-sm
                      sm:grid-cols-2
                    "
                  >
                    <div
                      class="
                        min-w-0 rounded-lg bg-sky-lightest p-3 text-ink-light
                      "
                    >
                      <dt class="mb-1 text-xs font-medium"
                        >{m.editor_conflict_current()}</dt
                      >
                      <dd class="whitespace-pre-wrap"
                        ><bdi>{item.before || m.editor_conflict_empty()}</bdi
                        ></dd
                      >
                    </div>
                    <div class="min-w-0 rounded-lg bg-primary-base/5 p-3">
                      <dt class="mb-1 text-xs font-medium text-primary-dark"
                        >{m.editor_conflict_mine()}</dt
                      >
                      <dd class="whitespace-pre-wrap"
                        ><bdi>{item.after || m.editor_conflict_empty()}</bdi
                        ></dd
                      >
                    </div>
                  </dl>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
        {#if offer}
          <CloseActivityRows
            sources={[offer.source]}
            {selection}
            disabled={busy || confirming || !!receipt}
          />
        {/if}
      </div>
    {:else if result?.kind === "blocked" || result?.kind === "repair"}
      <p role="alert">{result.message}</p>
    {:else if result?.kind === "satisfied" && !busy}
      <p role="status">{m.published_comparison_saved_refresh()}</p>
    {:else}
      <p role="status">{m.mapping_publish_check_pending()}</p>
    {/if}
    {#snippet footer()}
      <Button variant="neutral" size="control" disabled={busy} onclick={close}
        >{receipt
          ? m.editor_discard_changes()
          : m.project_create_cancel()}</Button
      >
      {#if result?.kind === "ready"}
        <Button
          variant="solid"
          size="control"
          loading={busy}
          disabled={!session.client}
          onclick={requestSave}
          >{receipt
            ? m.org_check_again()
            : m.conversation_settings_save()}</Button
        >
      {:else if result?.kind === "repair"}
        <Button
          variant="solid"
          size="control"
          href={result.link.href}
          onclick={close}>{result.link.label}</Button
        >
      {:else if result?.kind === "blocked"}
        <Button variant="solid" size="control" loading={busy} onclick={review}
          >{m.auth_retry()}</Button
        >
      {:else if result?.kind === "satisfied"}
        <Button variant="solid" size="control" loading={busy} onclick={refresh}
          >{m.org_check_again()}</Button
        >
      {/if}
    {/snippet}
  </Dialog>
{/if}
