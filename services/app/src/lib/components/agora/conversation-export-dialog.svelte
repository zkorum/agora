<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { tick } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import type {
    ConversationExports,
    ExportOptions,
  } from "#lib/api/conversation-exports.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";

  import ConversationExportDetails from "./conversation-export-details.svelte";
  import {
    exportDates,
    exportStatuses,
  } from "./conversation-export-presentation.js";
  import ConversationExportTrigger from "./conversation-export-trigger.svelte";

  let {
    source,
    activityTitle,
    audience = "participant",
    triggerId,
  }: {
    source: ConversationExports;
    activityTitle: string;
    audience?: "management" | "participant";
    triggerId?: string;
  } = $props();

  const uid = $props.id();
  const dates = exportDates();
  let open = $state(false);
  let trigger = $state.raw<HTMLElement | null>(null);
  let dialog = $state.raw<HTMLElement | null>(null);
  let selected = $state<string>();
  let requesting = $state(false);
  let format = $state<ExportOptions["format"]>("xlsx");
  let notice = $state<string>();
  let previousFocusId: string | undefined;
  let previousScroll = 0;
  let revision = $state(0);
  const overviewVisible = $derived(
    open && selected === undefined && !requesting,
  );
  const accountScope = $derived(source.accountScope);
  const resource = $derived(
    accountScope
      ? [
          "conversation-export",
          accountScope.userId,
          accountScope.conversationSlugId,
          audience,
        ]
      : ["conversation-export", uid, open ? revision : "closed"],
  );
  const privateMeta = $derived({
    privateResultsUserId: accountScope?.userId,
    managedConversationSlugId:
      audience === "management" ? accountScope?.conversationSlugId : undefined,
  });

  // Keep history on a same-account return. The Request button waits for
  // both reads to finish and stays locked while a submission is reconciled.
  const readiness = createQuery(() => ({
    ...safeReadRetry,
    queryKey: [...resource, "readiness"],
    meta: privateMeta,
    enabled: overviewVisible,
    queryFn: ({ signal }) => source.readiness(signal),
    gcTime: accountScope ? undefined : 0,
    refetchInterval: (query) => {
      if (query.state.error) return false;
      const state = query.state.data;
      if (state?.status === "active") return 3000;
      if (state?.status !== "cooldown") return false;
      return Math.min(
        2_147_483_647,
        Math.max(1000, Date.parse(state.cooldownEndsAt) - Date.now()),
      );
    },
  }));
  const history = createQuery(() => ({
    ...safeReadRetry,
    queryKey: [...resource, "history"],
    meta: privateMeta,
    enabled: overviewVisible,
    queryFn: ({ signal }) => source.history(signal),
    gcTime: accountScope ? undefined : 0,
    refetchInterval: (query) =>
      !query.state.error &&
      query.state.data?.some((report) => report.status === "processing")
        ? 3000
        : false,
  }));
  const currentReadiness = $derived(
    readiness.isSuccess ? readiness.data : undefined,
  );
  const accessDenied = $derived(
    [readiness.error, history.error].some((error) =>
      hasHttpStatus(error, [401, 403, 404]),
    ),
  );
  const historyRows = $derived(
    !accessDenied && (!history.isError || isTransientReadFailure(history.error))
      ? history.data
      : undefined,
  );
  const canIncludeVotes = $derived(
    currentReadiness?.status === "ready" &&
      currentReadiness.canIncludeVotes === true,
  );
  const canRequest = $derived(
    overviewVisible &&
      currentReadiness?.status === "ready" &&
      !accessDenied &&
      history.isSuccess &&
      !history.data.some((report) => report.status === "processing") &&
      !readiness.isFetching &&
      !history.isFetching,
  );
  function show() {
    format = "xlsx";
    selected = undefined;
    notice = undefined;
    revision++;
    open = true;
  }
  let refreshingRevision = $state<number>();
  const refreshing = $derived(refreshingRevision === revision);
  async function refresh() {
    if (refreshing || requesting || readiness.isFetching || history.isFetching)
      return;
    const current = revision;
    refreshingRevision = current;
    notice = undefined;
    try {
      await Promise.all([readiness.refetch(), history.refetch()]);
    } finally {
      if (refreshingRevision === current) refreshingRevision = undefined;
    }
  }
  function getScrollBody() {
    return dialog?.querySelector("[data-dialog-scroll-body]");
  }
  async function showDetails({ id, from }: { id: string; from: string }) {
    previousFocusId = from;
    previousScroll = getScrollBody()?.scrollTop ?? 0;
    selected = id;
    await tick();
    const scrollBody = getScrollBody();
    if (!scrollBody || !open || selected !== id) return;
    scrollBody.scrollTop = 0;
    document.getElementById(`${uid}-back`)?.focus({ preventScroll: true });
  }
  async function back() {
    selected = undefined;
    await tick();
    const scrollBody = getScrollBody();
    if (!scrollBody || !open) return;
    scrollBody.scrollTop = previousScroll;
    const previous =
      previousFocusId && document.getElementById(previousFocusId);
    if (previous && !previous.matches(":disabled"))
      previous.focus({ preventScroll: true });
    else document.getElementById(`${uid}-history`)?.focus();
  }
  async function request(event: SubmitEvent) {
    event.preventDefault();
    if (!canRequest || !(event.currentTarget instanceof HTMLFormElement))
      return;
    const includeVotes =
      canIncludeVotes && new FormData(event.currentTarget).has("includeVotes");
    const requestRevision = revision;
    requesting = true;
    notice = undefined;
    try {
      const result = await source.request({ format, includeVotes });
      if (!open || revision !== requestRevision || !trigger?.isConnected)
        return;
      if (result.success && result.status === "queued") {
        await showDetails({ id: result.exportSlugId, from: `${uid}-request` });
      } else if (
        !result.success &&
        result.reason !== "active_export_in_progress"
      ) {
        notice =
          result.reason === "no_opinions"
            ? m.conversation_export_no_opinions()
            : m.conversation_export_unavailable();
      }
    } catch (error) {
      if (open && revision === requestRevision && trigger?.isConnected) {
        notice = isUncertainWrite(error)
          ? m.conversation_export_request_error()
          : m.conversation_export_unavailable();
        if (accountScope) {
          await Promise.all([readiness.refetch(), history.refetch()]);
        }
      }
    } finally {
      revision++;
      requesting = false;
    }
  }
</script>

{#snippet historyBack()}
  <DialogBackButton
    id={`${uid}-back`}
    label={m.conversation_export_back()}
    onclick={back}
  />
{/snippet}

<ConversationExportTrigger
  id={triggerId}
  bind:ref={trigger}
  expanded={open}
  onclick={show}
/>
<Dialog
  bind:open
  dir={getTextDirection()}
  title={selected
    ? m.conversation_export_details()
    : m.conversation_export_title()}
  backAction={selected ? historyBack : undefined}
  closeLabel={m.workspace_dialog_close()}
  bind:contentRef={dialog}
  contentProps={{
    onEscapeKeydown(event: KeyboardEvent) {
      if (!selected) return;
      event.preventDefault();
      void back();
    },
    onCloseAutoFocus: (event: Event) => {
      if (trigger?.isConnected) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
      }
    },
  }}
>
  <div class="pt-4">
    {#if open && selected}
      {#key selected}
        <ConversationExportDetails
          {source}
          {audience}
          exportSlugId={selected}
        />
      {/key}
    {:else if open}
      <div class="grid min-w-0 gap-6 p-1">
        <form class="grid justify-items-start gap-3" onsubmit={request}>
          {#if !source.sample}
            <p class="wrap-anywhere text-ink-light">
              {m.conversation_export_description({ title: activityTitle })}
            </p>
          {/if}
          <SegmentedControl
            label={m.conversation_export_format()}
            items={[
              {
                value: "xlsx",
                label: `${m.conversation_export_spreadsheet()} (.xlsx)`,
              },
              {
                value: "parquet",
                label: `${m.conversation_export_package()} (Parquet ZIP)`,
              },
            ]}
            value={format}
            disabled={requesting}
            onchange={(value: string) => {
              if (value === "xlsx" || value === "parquet") format = value;
            }}
          />
          {#if canIncludeVotes}
            <CheckboxField
              label={m.conversation_export_votes()}
              name="includeVotes"
              disabled={requesting}
            />
          {/if}
          <Button
            id={`${uid}-request`}
            variant="solid"
            size="control"
            loading={requesting}
            disabled={!canRequest}
            type="submit"
          >
            <span class="icon-[lucide--download] size-4" aria-hidden="true"
            ></span>
            {m.conversation_export_request()}
          </Button>
          {#if notice}<p role="status">{notice}</p>{/if}
          {#if !accessDenied && currentReadiness?.status === "active"}
            {@const activeId = currentReadiness.exportSlugId}
            <p role="status">{m.conversation_export_active()}</p>
            <Button
              id={`${uid}-active`}
              size="control"
              variant="outline"
              onclick={() =>
                showDetails({ id: activeId, from: `${uid}-active` })}
              >{m.conversation_export_view()}</Button
            >
          {:else if !accessDenied && currentReadiness?.status === "cooldown"}
            <p role="status"
              >{m.conversation_export_cooldown({
                date: dates.format(Date.parse(currentReadiness.cooldownEndsAt)),
              })}</p
            >
          {/if}
        </form>
        <section class="grid min-w-0 gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3
              id={`${uid}-history`}
              tabindex="-1"
              class="text-lg font-semibold"
              >{m.conversation_export_history()}</h3
            >
            <Button
              variant="neutral"
              size="control"
              loading={refreshing}
              disabled={!refreshing &&
                (readiness.isFetching || history.isFetching || requesting)}
              onclick={refresh}
            >
              {#if !refreshing}<span
                  class="icon-[lucide--refresh-cw] size-4"
                  aria-hidden="true"
                ></span>{/if}
              {m.conversation_export_refresh()}
            </Button>
          </div>
          {#if showReadRetry(readiness) || showReadRetry(history)}
            <p role="alert">{m.conversation_export_read_error()}</p>
          {/if}
          {#if historyRows}
            <ul class="grid gap-2">
              {#each historyRows as report (report.exportSlugId)}
                {@const rowId = `${uid}-report-${report.exportSlugId}`}
                <li>
                  <Button
                    id={rowId}
                    disabled={requesting}
                    variant="neutral"
                    size="control"
                    class="
                      w-full flex-wrap justify-start gap-x-3 gap-y-1 py-3
                      text-start whitespace-normal
                    "
                    onclick={() =>
                      showDetails({ id: report.exportSlugId, from: rowId })}
                  >
                    <time datetime={report.createdAt}
                      >{dates.format(Date.parse(report.createdAt))}</time
                    >
                    <span
                      class="
                        ms-auto flex items-center gap-2 text-end text-sm
                        text-ink-light
                      "
                    >
                      {exportStatuses[report.status]()}
                      <span
                        class="
                          icon-[lucide--chevron-right] size-4 shrink-0
                          rtl:-scale-x-100
                        "
                        aria-hidden="true"
                      ></span>
                    </span>
                  </Button>
                </li>
              {/each}
            </ul>
            {#if !historyRows.length}<p class="text-ink-light"
                >{m.conversation_export_empty()}</p
              >{/if}
          {:else if history.isPending && !showReadRetry(history)}
            <p role="status">{m.conversation_export_loading()}</p>
          {/if}
        </section>
      </div>
    {/if}
  </div>
</Dialog>
