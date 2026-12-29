<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick } from "svelte";

  import { refreshActiveSession } from "#lib/api/active-session.js";
  import { refreshLiveReportQueries } from "#lib/api/activity-report-cache.js";
  import { participantReportScope } from "#lib/api/activity-report-scope.js";
  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { withdrawalStatusOptions } from "#lib/api/closed-vote-withdrawal.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import {
    forgetParticipationStatus,
    type ParticipationEntry,
  } from "#lib/api/participation-onboarding.js";
  import { qvResultsOptions } from "#lib/api/published-qv.js";
  import {
    qvDraft,
    type QvEdits,
    qvRows,
    type QvSession,
    readQvBallot,
    writeQvBallot,
  } from "#lib/api/qv-ballot.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import { ballotTiming, confirmWrite } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import type { QvAllocationRow } from "$logic/agora/qv-allocation.js";
  import { visibleSlots } from "$logic/agora/visible-slots.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import type { QvItemReading } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Spinner from "$ui/shared/spinner.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import ContributionTranslation from "./contribution-translation.svelte";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import ParticipantQv from "./participant-qv.svelte";
  import { getParticipationAccess } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedQvResults from "./published-qv-results.svelte";
  import RoutedActivityTabs from "./routed-activity-tabs.svelte";

  let {
    conversationSlugId,
    sharePublicSlug,
    viewerId,
    client,
    locale,
    entry,
    href,
    closed,
    analysis,
    admitted,
    refresh,
  }: {
    conversationSlugId: string;
    sharePublicSlug: string | undefined;
    viewerId: string | undefined;
    client: Client | undefined;
    locale: Locale;
    entry: ParticipationEntry | undefined;
    href: string;
    closed: boolean;
    analysis: boolean;
    admitted: boolean;
    refresh: () => void;
  } = $props();

  const workspace = getWorkspaceProjects();
  const session = getProjectManagementSession();
  const access = getParticipationAccess();
  const cache = useQueryClient();
  const liveRefresh = getLiveRefresh();
  const lifetime = new AbortController();
  onDestroy(() => {
    lifetime.abort();
  });
  const store = $derived(workspace.participantSession.qvEdits);
  const edits = $derived(store.get(conversationSlugId));
  const draft = $derived(edits?.draft);
  const pending = $derived(edits?.pending);
  const key = $derived(["qv-ballot", viewerId, conversationSlugId, locale]);
  // Keep positions only for the current ballot refresh. A missing item may
  // have been moderated, so it has no readable document or author.
  let previousItems = $state.raw<readonly string[]>([]);
  const query = createQuery<QvSession>(() => ({
    queryKey: key,
    enabled: admitted && !!(viewerId ? session.client : client),
    gcTime: 0,
    ...safeReadRetry,
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
    queryFn: async ({ signal, queryKey }) => {
      const reader = viewerId ? session.client : client;
      const owner = viewerId;
      const drafts = store;
      if (!reader) throw new Error("Missing reader");
      try {
        const result = await readQvBallot({
          client: reader,
          conversationSlugId,
          locale,
          signal,
        });
        throwIfAborted(signal);
        if (result.viewerId !== owner) throw new Error("Ballot owner changed");
        const previous = cache.getQueryData<QvSession>(queryKey);
        previousItems =
          !analysis && previous && previous.viewerId === owner
            ? previous.items.map((item) => item.slugId)
            : [];
        if (result.isClosed !== closed) refresh();
        return result;
      } catch (error) {
        if (!signal.aborted && !isTransientReadFailure(error)) {
          if (hasHttpStatus(error, 403) || hasHttpStatus(error, 404))
            drafts.delete(conversationSlugId);
          session.reportSessionError(error);
          refresh();
        }
        throw error;
      }
    },
  }));
  const ballot = $derived(
    query.data?.viewerId === viewerId &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const saved = $derived(ballot?.response.saved);
  const slotIds = $derived(
    visibleSlots({
      current: ballot?.items.map((item) => item.slugId) ?? [],
      previous: previousItems,
    }),
  );
  const readings = $derived(
    new Map(
      ballot?.items.map(({ slugId, displayContent }) => [
        slugId,
        displayContent,
      ]),
    ),
  );
  const confirmed = $derived(
    ballot ? qvRows({ ballot, allocations: saved?.allocations }) : [],
  );
  const locked = $derived(closed || !!ballot?.isClosed);
  const changed = $derived(
    !!draft &&
      !!ballot &&
      (draft.revision !== ballot.response.revision ||
        draft.statementSetRevision !== ballot.statementSetRevision ||
        // Moderation can hide an item without changing the locked revision.
        draft.allocations.some(({ itemId, sourceVersion }) => {
          const display = readings.get(itemId);
          return (
            display?.status !== "available" ||
            display.sourceVersion !== sourceVersion
          );
        })),
  );
  const rows = $derived(
    ballot && draft && !locked && !changed && access.restriction !== "all"
      ? qvRows({ ballot, allocations: draft.allocations })
      : confirmed,
  );
  const unavailable = $derived(
    !!ballot &&
      (confirmed.length !== ballot.items.length ||
        saved?.allocations.some(
          (item) =>
            !confirmed.some(
              (row) => row.id === item.itemId && row.votes === item.votes,
            ),
        )),
  );
  const reportScope = $derived(
    participantReportScope({
      client,
      conversationSlugId,
      getUserId: () => viewerId,
      locale,
      session,
    }),
  );
  const reportOptions = $derived(qvResultsOptions(reportScope));
  const report = createQuery(() => reportOptions);
  const result = $derived(
    !report.isError || isTransientReadFailure(report.error)
      ? report.data
      : undefined,
  );
  const participantCount = $derived(
    locked
      ? result?.status === "ready" && closed
        ? result.participantCount
        : undefined
      : result?.status === "open" ||
          (result?.status === "restricted" && result.reason === "while_closed")
        ? ballot?.participantCount
        : undefined,
  );
  const withdrawal = createQuery(() => ({
    ...withdrawalStatusOptions({
      client: session.client,
      conversationSlugId,
      queryKey: [
        "qv-withdrawal",
        viewerId,
        conversationSlugId,
        ballot?.response.revision,
        closed,
      ],
    }),
    enabled: !!(
      admitted &&
      closed &&
      ballot?.isClosed &&
      saved &&
      viewerId &&
      session.client
    ),
  }));
  const retryBallot = $derived(showReadRetry(query));
  const retryWithdrawal = $derived(locked && showReadRetry(withdrawal));
  const epoch = $derived(
    closed && withdrawal.data?.available && !withdrawal.isError
      ? withdrawal.data.closeEpoch
      : undefined,
  );
  function observe() {
    const slug = conversationSlugId;
    function refreshBallot() {
      return cache.invalidateQueries({
        queryKey: ["qv-ballot", viewerId, slug],
      });
    }
    function refreshBallotAndWithdrawal() {
      return Promise.all([
        refreshBallot(),
        cache.invalidateQueries({
          queryKey: ["qv-withdrawal", viewerId, slug],
        }),
      ]);
    }
    const stop = subscribeToReport({
      liveRefresh,
      conversationSlugId: slug,
      method: "qv",
      onGap: () => void refreshBallotAndWithdrawal(),
      onQvStats: refreshBallot,
      onVisibilityChange: () => void refreshBallot(),
      async refresh() {
        await Promise.all([
          refreshBallotAndWithdrawal(),
          refreshLiveReportQueries({
            cache,
            filters: { queryKey: reportOptions.queryKey, exact: true },
          }),
        ]);
      },
    });
    return stop;
  }

  let editor = $state<{
    submitButton: () => HTMLButtonElement | null;
    focusBallot: (target: "allocation" | "withdraw") => void;
  }>();
  let busy = $state(false);
  let slow = $state(false);
  let checking = $state(false);
  let notice = $state.raw<{ owner: string | undefined; message: string }>();
  function ballotNotice(message: string) {
    return { owner: viewerId, message };
  }
  function change(next: readonly QvAllocationRow[] | undefined) {
    if (!ballot || busy || pending || locked || !access.canVote) return;
    notice = undefined;
    if (next?.some((row, index) => row.votes !== confirmed[index]?.votes))
      workspace.participantSession.qvEdits.set(conversationSlugId, {
        draft: qvDraft({ ballot, rows: next }),
      });
    else store.delete(conversationSlugId);
  }
  function review() {
    if (!draft || !ballot) return;
    change(qvRows({ ballot, allocations: draft.allocations }));
  }
  function ballotForSave() {
    if (!admitted || !access.canVote || analysis || !draft || pending) return;
    if (!locked && !changed && !unavailable) return ballot;
  }
  async function submit(
    opener: HTMLElement,
    action: "save" | "withdraw" | "check",
  ) {
    const signed = session.client;
    if (!ballot || !signed || busy || !admitted || !entry) return;
    let submittedBallot = ballot;
    const input = draft;
    const checkOnly = action === "check";
    const command: QvEdits["pending"] = checkOnly
      ? pending
      : {
          commandId: crypto.randomUUID(),
          action:
            action === "withdraw" ? "withdraw" : saved ? "replace" : "save",
        };
    if (
      !command ||
      (!checkOnly &&
        (pending ||
          (action === "save" && !ballotForSave()) ||
          (action === "withdraw" && (!saved || (locked && !epoch)))))
    )
      return;
    const { signal } = lifetime;
    let activeStore = store;
    const current = () => !signal.aborted && activeStore === store;
    const scope = {
      client: signed,
      conversationSlugId,
      locale,
      signal,
      commandId: command.commandId,
    };
    busy = true;
    notice = undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let outcome: QvSession | undefined;
    let reply: Awaited<ReturnType<typeof writeQvBallot>>;
    try {
      if (action === "save") {
        const admission = await entry.requestParticipation({
          action: "vote",
          opener,
          allowRecentStatus: true,
        });
        if (
          signal.aborted ||
          admission.kind === "interrupted" ||
          admission.viewerId !== viewerId
        )
          return;
        const transfer = submittedBallot.viewerId !== viewerId;
        if (transfer) {
          if (submittedBallot.viewerId || !input || edits) {
            if (admission.kind === "ready")
              notice = ballotNotice(m.authoring_action_failed());
            return;
          }
          activeStore = store;
          activeStore.set(conversationSlugId, { draft: input });
        }
        if (!current()) return;
        // Login starts a private read. Join it, or refresh a ballot that
        // stayed mounted for the same viewer throughout onboarding.
        const refreshBallot = transfer
          ? query.isEnabled && (query.isPending || query.isFetching)
          : admission.kind === "ready" && admission.onboarded;
        if (refreshBallot) {
          await query.refetch({ cancelRefetch: false });
          await tick();
        }
        if (admission.kind === "returned") {
          if (current() && !analysis) {
            busy = false;
            await tick();
            if (current() && document.activeElement === document.body)
              editor?.submitButton()?.focus({ preventScroll: true });
          }
          return;
        }
        const ready = ballotForSave();
        if (
          !ready ||
          ready.viewerId !== admission.viewerId ||
          (admission.onboarded && !query.isSuccess) ||
          draft !== input ||
          (!submittedBallot.response.saved && ready.response.saved)
        )
          return;
        submittedBallot = ready;
      }
      if (!current()) return;
      activeStore.set(conversationSlugId, { draft: input, pending: command });
      timer = setTimeout(() => {
        slow = true;
      }, ballotTiming.slowWriteMs);
      async function identify() {
        if (submittedBallot.viewerId) return current();
        const identity = await refreshActiveSession({
          client: scope.client,
          queryClient: cache,
        });
        await tick();
        if (
          signal.aborted ||
          identity.kind !== "guest" ||
          identity.userId !== viewerId ||
          (reply?.success && identity.userId !== reply.loginStatus.userId)
        )
          return false;
        activeStore = store;
        activeStore.set(conversationSlugId, { draft: input, pending: command });
        return true;
      }
      const confirmedWrite = await confirmWrite({
        signal,
        onReadError: session.reportSessionError,
        write: checkOnly
          ? undefined
          : async () => {
              reply = await writeQvBallot({
                ...scope,
                ballot: submittedBallot,
                draft: action === "save" ? input : undefined,
                closeEpoch: epoch,
              });
            },
        read: async () => {
          checking = true;
          if (!(await identify())) return false;
          const fresh = await readQvBallot(scope);
          if (
            !current() ||
            fresh.viewerId !== viewerId ||
            !fresh.confirmedRevision
          )
            return false;
          outcome = fresh;
          return true;
        },
      });
      if (!current() || !confirmedWrite) return;
      if (reply && !reply.success) {
        forgetParticipationStatus({ cache, conversationSlugId });
        activeStore.set(conversationSlugId, { draft: input });
        refresh();
        void query.refetch();
        if (reply.reason === "conversation_closed") return;
        if (action === "save" && "participationStatus" in reply) {
          const admission = await entry.requestParticipation({
            action: "vote",
            opener,
          });
          if (admission.kind !== "ready" || admission.viewerId !== viewerId)
            return;
        }
        notice = ballotNotice(m.authoring_action_failed());
        return;
      }
      if (!checking && !submittedBallot.viewerId && !(await identify())) return;
      if (!current()) return;
      const target = key;
      await cache.cancelQueries({ queryKey: target, exact: true });
      if (!current()) return;
      const cached = cache.getQueryData<QvSession>(target);
      if (reply)
        outcome = {
          ...(cached ?? submittedBallot),
          viewerId: reply.loginStatus.userId,
          response: reply.response,
          confirmedRevision: undefined,
        };
      const latest = outcome;
      if (
        latest &&
        latest.viewerId === viewerId &&
        latest.response.revision >= (cached?.response.revision ?? 0)
      )
        cache.setQueryData(target, latest);
      const resetWithdrawnBallot =
        !latest &&
        submittedBallot.isClosed &&
        command.action === "withdraw" &&
        (cached?.response.revision ?? 0) <= submittedBallot.response.revision;
      const superseded =
        latest?.confirmedRevision !== undefined &&
        latest.confirmedRevision !== latest.response.revision;
      if ((superseded || command.action === "withdraw") && input)
        activeStore.set(conversationSlugId, { draft: input });
      else activeStore.delete(conversationSlugId);
      if (superseded) notice = ballotNotice(m.participant_qv_changed());
      else
        showSuccessToast({
          id: `qv-${conversationSlugId}`,
          message:
            command.action === "withdraw"
              ? m.participant_qv_withdrawn()
              : command.action === "save"
                ? m.participant_qv_submitted()
                : m.participant_qv_updated(),
        });
      if (resetWithdrawnBallot)
        void cache.resetQueries({ queryKey: target, exact: true });
      else void cache.invalidateQueries({ queryKey: target });
    } catch (error) {
      if (!current()) return;
      session.reportSessionError(error);
      if (!checkOnly && !outcome) {
        if (action === "save")
          forgetParticipationStatus({ cache, conversationSlugId });
        activeStore.set(conversationSlugId, { draft: input });
        if (access.reportRestriction(error)) return;
        notice = ballotNotice(m.authoring_action_failed());
      }
      refresh();
      void query.refetch();
    } finally {
      clearTimeout(timer);
      busy = slow = checking = false;
      await tick();
      if (
        current() &&
        !analysis &&
        !pending &&
        !notice &&
        !changed &&
        !store.has(conversationSlugId)
      )
        editor?.focusBallot(saved ? "withdraw" : "allocation");
    }
  }
  let checkButton = $state<HTMLButtonElement | null>(null);
  function resume() {
    if (pending && checkButton && !busy) void submit(checkButton, "check");
  }
  let pinnedHeight = $state(0);
</script>

<svelte:window ononline={resume} />
<div {@attach observe} style:--analysis-sticky-top={`${pinnedHeight}px`}>
  <RoutedActivityTabs
    {sharePublicSlug}
    bind:pinnedHeight
    {conversationSlugId}
    {href}
    method="qv"
    {analysis}
    statementCount={ballot?.items.length}
    counts={participantCount === undefined
      ? undefined
      : { kind: "qv", open: !locked, participantCount }}
  />
  {#if retryBallot || retryWithdrawal || unavailable}
    <ReadRetry
      message={unavailable
        ? m.participant_qv_unavailable()
        : retryBallot
          ? m.participant_ballot_load_failed()
          : m.participant_withdrawal_status_failed()}
      loading={query.isFetching || (retryWithdrawal && withdrawal.isFetching)}
      retry={() => {
        if (retryBallot || unavailable)
          void query.refetch({ cancelRefetch: false });
        if (retryWithdrawal) void withdrawal.refetch({ cancelRefetch: false });
      }}
    />
  {/if}
  {#if analysis}
    <PublishedQvResults
      scope={reportScope}
      isClosed={closed}
      personal={ballot
        ? { rows: confirmed, allowOpposition: ballot.allowOpposition, readings }
        : undefined}
    />
  {:else if ballot}
    {#if changed && !locked && !pending && access.canVote}
      <div
        class="
          mb-4 flex min-w-0 flex-wrap items-center gap-2 text-ink-dark
          compact-ballot:mb-2
        "
      >
        <p role="status" class="basis-full text-sm wrap-anywhere">
          {m.participant_qv_changed()}
        </p>
        <Button
          variant="neutral"
          size="control"
          class="
            max-w-full wrap-anywhere whitespace-normal
            compact-ballot:min-h-11
          "
          onclick={review}>{m.participant_qv_review()}</Button
        >
        <Button
          variant="quiet"
          size="control"
          class="
            max-w-full wrap-anywhere whitespace-normal
            compact-ballot:min-h-11
          "
          onclick={() => {
            change(undefined);
          }}>{m.project_create_cancel()}</Button
        >
      </div>
    {/if}
    {#snippet feedback()}
      {#if busy}
        <span
          role="status"
          class="inline-flex items-center gap-2 text-sm text-ink-light"
        >
          <Spinner />
          <span class={{ "sr-only": !slow && !checking }}
            >{checking
              ? m.participant_qv_checking()
              : m.participant_qv_saving()}</span
          >
        </span>
      {:else if pending}
        <p role="status" class="text-sm wrap-anywhere"
          >{m.participant_qv_unknown()}</p
        >
        <Button
          bind:ref={checkButton}
          variant="neutral"
          size="control"
          class="
            my-1 max-w-full wrap-anywhere whitespace-normal
            compact-ballot:min-h-11
          "
          onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
            void submit(event.currentTarget, "check")}
          >{m.org_check_again()}</Button
        >
      {:else if (locked || access.restriction === "all") && draft}
        <p role="status" class="mb-1 text-sm wrap-anywhere text-ink-light"
          >{m.participant_qv_draft()}</p
        >
      {:else if notice && notice.owner === viewerId}
        <p role="status" class="mb-1 text-sm wrap-anywhere text-ink-light"
          >{notice.message}</p
        >
      {/if}
    {/snippet}
    {#key `${viewerId}:${ballot.response.revision}:${locked}:${epoch}`}
      {#snippet itemReading(
        itemSlugId: string,
        render: Parameters<QvItemReading>[1],
      )}
        {@const displayContent = readings.get(itemSlugId)}
        {#if displayContent?.status === "available"}
          {@const sourceVersion = displayContent.sourceVersion}
          <ContributionTranslation
            {locale}
            subject={{
              kind: "ranking_item",
              conversationSlugId,
              itemSlugId,
              sourceVersion,
            }}
            {displayContent}
          >
            {#snippet text(displayedText: string, control: Snippet)}
              {#snippet actions()}
                <AbuseMenu
                  target={{
                    kind: "prioritizationItem",
                    conversationSlugId,
                    itemSlugId,
                    sourceVersion,
                  }}
                  {displayedText}
                />
              {/snippet}
              {@render render(displayedText, control, actions)}
            {/snippet}
          </ContributionTranslation>
        {/if}
      {/snippet}
      <ParticipantQv
        bind:this={editor}
        {rows}
        allowOpposition={ballot.allowOpposition}
        linkedResponses={ballot.linkedGathering}
        open={!locked}
        submitted={!!saved}
        allowParticipation={() => admitted}
        live={{
          dirty: !!draft && access.canVote,
          change,
          feedback,
          itemReading,
          slotIds,
          canWithdraw: !!epoch,
          confirmed,
          withdrawalBlocked: busy || !!pending || !admitted,
          blocked:
            !access.canVote ||
            busy ||
            !!pending ||
            (changed && !locked) ||
            (!!unavailable && !locked) ||
            !admitted,
        }}
        onsave={(_: readonly QvAllocationRow[], trigger: HTMLElement) =>
          void submit(trigger, "save")}
        onwithdraw={(trigger: HTMLElement) => void submit(trigger, "withdraw")}
      />
    {/key}
  {:else if session.identityStatus === "unavailable"}
    <p role="status">{m.auth_session_error()}</p>
  {:else if !retryBallot}
    <ActivitySkeleton view="ballot" />
  {/if}
</div>
