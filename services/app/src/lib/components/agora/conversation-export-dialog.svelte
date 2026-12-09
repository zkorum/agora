<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { tick } from "svelte";

  import type {
    ConversationExports,
    ExportOptions,
  } from "#lib/api/conversation-exports.js";
  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";

  import ConversationExportDetails from "./conversation-export-details.svelte";

  let {
    source,
    activityTitle,
  }: {
    source: ConversationExports;
    activityTitle: string;
  } = $props();

  const uid = $props.id();
  const dates = new Intl.DateTimeFormat(getLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const statuses = {
    processing: m.conversation_export_processing,
    completed: m.conversation_export_completed,
    expired: m.conversation_export_expired,
    cancelled: m.conversation_export_cancelled,
    failed: m.conversation_export_failed,
  };
  let open = $state(false);
  let trigger = $state.raw<HTMLElement | null>(null);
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

  // A new scope on open and after every write requires *both* reads to
  // succeed again. A cached "ready" cannot authorize a duplicate request.
  const readiness = createQuery(() => ({
    ...safeReadRetry,
    queryKey: [
      "conversation-export",
      uid,
      open ? revision : "closed",
      "readiness",
    ],
    enabled: overviewVisible,
    queryFn: () => source.readiness(),
    gcTime: 0,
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
    queryKey: [
      "conversation-export",
      uid,
      open ? revision : "closed",
      "history",
    ],
    enabled: overviewVisible,
    queryFn: () => source.history(),
    gcTime: 0,
    refetchInterval: (query) =>
      !query.state.error &&
      query.state.data?.some((report) => report.status === "processing")
        ? 3000
        : false,
  }));
  const currentReadiness = $derived(
    readiness.isSuccess ? readiness.data : undefined,
  );
  const canIncludeVotes = $derived(
    currentReadiness?.status === "ready" &&
      currentReadiness.canIncludeVotes === true,
  );
  const canRequest = $derived(
    overviewVisible &&
      currentReadiness?.status === "ready" &&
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
  async function refresh() {
    notice = undefined;
    await Promise.all([readiness.refetch(), history.refetch()]);
  }
  async function showDetails({ id, from }: { id: string; from: string }) {
    previousFocusId = from;
    previousScroll = document.getElementById(`${uid}-scroll`)?.scrollTop ?? 0;
    selected = id;
    await tick();
    const scrollBody = document.getElementById(`${uid}-scroll`);
    if (!scrollBody || !open || selected !== id) return;
    scrollBody.scrollTop = 0;
    document.getElementById(`${uid}-back`)?.focus({ preventScroll: true });
  }
  async function back() {
    selected = undefined;
    await tick();
    const scrollBody = document.getElementById(`${uid}-scroll`);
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
    } catch {
      if (open && revision === requestRevision)
        notice = m.conversation_export_request_error();
    } finally {
      revision++;
      requesting = false;
    }
  }
</script>

<Button
  bind:ref={trigger}
  variant="unstyled"
  aria-haspopup="dialog"
  aria-expanded={open}
  class="
    ms-auto inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5
    rounded-md px-1.5 py-1 text-start text-xs font-medium text-ink-base
    hover:bg-sky-lightest hover:text-primary-dark
    focus-visible:outline-2 focus-visible:outline-offset-2
    focus-visible:outline-primary-base
  "
  onclick={show}
>
  <span class="icon-[lucide--download] size-3.5 shrink-0" aria-hidden="true"
  ></span>
  {m.conversation_export_title()}
</Button>
<Dialog
  bind:open
  dir={getTextDirection()}
  title={selected
    ? m.conversation_export_details()
    : m.conversation_export_title()}
  closeLabel={m.workspace_dialog_close()}
  variant="settings"
  contentProps={{
    class: "md:max-w-[594px] md:max-h-[min(640px,calc(100dvh-32px))]",
    onCloseAutoFocus: (event: Event) => {
      if (trigger?.isConnected) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
      }
    },
  }}
>
  {#snippet backAction()}
    {#if selected}
      <DialogBackButton
        id={`${uid}-back`}
        iconOnly
        label={m.conversation_export_back()}
        onclick={back}
      />
    {/if}
  {/snippet}
  <div id={`${uid}-scroll`} class="h-full overflow-y-auto overscroll-contain">
    {#if open && selected}
      {#key selected}
        <ConversationExportDetails
          {source}
          exportSlugId={selected}
          {dates}
          {statuses}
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
          {#if currentReadiness?.status === "active"}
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
          {:else if currentReadiness?.status === "cooldown"}
            <p role="status"
              >{m.conversation_export_cooldown({
                date: dates.format(Date.parse(currentReadiness.cooldownEndsAt)),
              })}</p
            >
          {:else if notice}<p role="status">{notice}</p>{/if}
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
              disabled={readiness.isFetching ||
                history.isFetching ||
                requesting}
              onclick={refresh}
            >
              <span class="icon-[lucide--refresh-cw] size-4" aria-hidden="true"
              ></span>
              {m.conversation_export_refresh()}
            </Button>
          </div>
          {#if readiness.isError || history.isError}
            <p role="alert">{m.conversation_export_read_error()}</p>
          {/if}
          {#if history.isSuccess}
            <ul class="grid gap-2">
              {#each history.data as report (report.exportSlugId)}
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
                      {statuses[report.status]()}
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
            {#if !history.data.length}<p class="text-ink-light"
                >{m.conversation_export_empty()}</p
              >{/if}
          {:else if history.isPending}
            <p role="status">{m.conversation_export_loading()}</p>
          {/if}
        </section>
      </div>
    {/if}
  </div>
</Dialog>
