<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import {
    type DeviceSession,
    deviceSessionsKey,
    readDeviceSessions,
  } from "#lib/api/device-sessions.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import { postApiV1AuthSessionsRevoke } from "#lib/api/generated/sdk.gen.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import { confirmWrite } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import type { AccountSettingsUser } from "./view-types.js";

  let {
    client,
    userId,
    actions,
    dir,
  }: {
    client: Client;
    userId: string;
    actions: AccountSettingsUser["sessionActions"];
    dir: "ltr" | "rtl";
  } = $props();

  const cache = useQueryClient();
  const lifetime = new AbortController();
  const signal = lifetime.signal;
  onDestroy(() => {
    lifetime.abort();
  });
  const key = $derived([deviceSessionsKey, userId]);
  function denied(error: unknown) {
    return hasHttpStatus(error, 401) || hasHttpStatus(error, 403);
  }
  const sessions = createQuery(() => ({
    queryKey: key,
    queryFn: async ({
      signal,
    }: {
      signal: AbortSignal;
    }): Promise<Awaited<ReturnType<typeof readDeviceSessions>> | "denied"> => {
      try {
        return await readDeviceSessions({ client, signal });
      } catch (error) {
        if (!signal.aborted) actions.reportError(error);
        // Replace the cached list on denial so a later outage cannot reveal it.
        if (denied(error)) return "denied";
        throw error;
      }
    },
    ...safeReadRetry,
    refetchOnReconnect: true,
    gcTime: 0,
  }));
  const list = $derived(sessions.data === "denied" ? undefined : sessions.data);
  const dates = $derived(
    new Intl.DateTimeFormat(getDisplayLocale(), {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }),
  );
  let confirmation = $state.raw<DeviceSession | "all">();
  let pending = $state.raw<DeviceSession>();
  let operation = $state<"revoke" | "check">();
  const busy = $derived(!!operation);
  const showRetry = $derived(
    showReadRetry(sessions) || sessions.data === "denied",
  );
  let refreshing = $state(false);
  async function refresh() {
    if (sessions.isFetching || busy) return;
    refreshing = true;
    try {
      await sessions.refetch();
    } finally {
      refreshing = false;
    }
  }
  let message = $state("");
  const headingId = $props.id();
  const locked = $derived(busy || !!pending);

  async function revoke(target: DeviceSession) {
    if (busy) return;
    message = "";
    const checkOnly = !!pending;
    operation = checkOnly ? "check" : "revoke";
    pending = target;
    const matches = (item: DeviceSession) =>
      item.didWrite === target.didWrite && item.startedAt === target.startedAt;
    // Use the list's own retry and denial handling. A failed refetch may still
    // carry cached rows, which cannot establish the outcome of this write.
    async function read() {
      const { isSuccess, data } = await sessions.refetch();
      return isSuccess && data !== "denied" && !data.others.some(matches);
    }
    async function write() {
      const { data } = await postApiV1AuthSessionsRevoke({
        client,
        signal,
        throwOnError: true,
        body: {
          expectedUserId: userId,
          didWrite: target.didWrite,
          expectedStartedAt: target.startedAt,
        },
      });
      throwIfAborted(signal);
      if (!data.revoked) {
        // A concurrent logout or reauthentication can make the selection stale.
        if (!(await read()))
          throw new Error("Session revocation not confirmed");
        return;
      }
      await cache.cancelQueries({ queryKey: key });
      throwIfAborted(signal);
      cache.setQueryData<typeof sessions.data>(key, (previous) =>
        !previous || previous === "denied"
          ? previous
          : {
              ...previous,
              others: previous.others.filter((item) => !matches(item)),
            },
      );
      void sessions.refetch();
    }
    try {
      const confirmed = await confirmWrite({
        signal,
        write: checkOnly ? undefined : write,
        read,
        onReadError: actions.reportError,
      });
      if (!confirmed || signal.aborted) return;
      pending = undefined;
      message = m.sessions_ended({ reference: target.reference });
    } catch (error) {
      if (signal.aborted) return;
      actions.reportError(error);
      pending = undefined;
      message = m.auth_request_error();
      if (denied(error)) void sessions.refetch();
    } finally {
      operation = undefined;
      await tick();
      if (!signal.aborted && !(checkOnly && pending))
        document.getElementById(headingId)?.focus({ preventScroll: true });
    }
  }

  function confirm() {
    const target = confirmation;
    confirmation = undefined;
    if (!target || locked || !list) return;
    if (target === "all") actions.logout("all");
    else void revoke(target);
  }
</script>

{#snippet datesFor(item: DeviceSession)}
  <div class="grid gap-1 text-sm text-ink-light">
    <span
      >{m.sessions_started({
        date: dates.format(new Date(item.startedAt)),
      })}</span
    >
    <span
      >{m.sessions_expires({
        date: dates.format(new Date(item.expiresAt)),
      })}</span
    >
  </div>
{/snippet}

<div class="flex items-center justify-between gap-3 text-sm text-ink-light">
  <p>{m.sessions_description()}</p>
  <Button
    variant="quiet"
    size="icon"
    aria-label={m.sessions_refresh()}
    title={m.sessions_refresh()}
    loading={refreshing}
    disabled={busy || (!refreshing && sessions.isFetching)}
    onclick={refresh}
  >
    <span class="icon-[lucide--refresh-cw] size-5" aria-hidden="true"></span>
  </Button>
</div>
{#if showRetry}
  <div
    role="alert"
    class="grid justify-items-start gap-2 text-sm text-ink-light"
  >
    {m.sessions_load_error()}
    <Button
      variant="neutral"
      size="control"
      disabled={busy || refreshing}
      loading={sessions.isFetching && !busy && !refreshing}
      onclick={() => void sessions.refetch()}>{m.auth_retry()}</Button
    >
  </div>
{/if}
{#if list}
  <section
    class="grid gap-2 rounded-xl border border-sky-lighter bg-sky-lightest p-4"
  >
    <h4 class="font-semibold"
      >{m.sessions_current()} ·
      <bdi dir="ltr">{list.current.reference}</bdi></h4
    >
    {@render datesFor(list.current)}
    <Button
      variant="neutral"
      size="control"
      class="justify-self-end"
      disabled={busy}
      onclick={() => {
        actions.logout("current");
      }}>{m.app_account_logout()}</Button
    >
  </section>
  <section>
    <h4 id={headingId} tabindex="-1" class="font-semibold"
      >{m.sessions_others()} ({list.others.length})</h4
    >
    <p role="status" class="text-sm text-ink-light">{message}</p>
    {#if pending && operation !== "revoke"}
      <div role="alert" class="mt-3 flex flex-wrap items-center gap-2 text-sm">
        {m.settings_change_unconfirmed()}
        <Button
          variant="neutral"
          size="control"
          loading={operation === "check"}
          onclick={() => pending && void revoke(pending)}
          >{m.sessions_check()}</Button
        >
        <Button
          variant="quiet"
          size="control"
          disabled={busy}
          onclick={() => {
            pending = undefined;
            void sessions.refetch();
          }}>{m.project_create_cancel()}</Button
        >
      </div>
    {/if}
    <ul class="divide-y divide-sky-lighter">
      {#each list.others as item (item.didWrite)}
        <li class="flex flex-wrap items-center justify-between gap-3 py-4">
          <div class="grid gap-1">
            <h5 class="font-medium"
              >{m.sessions_other()} · <bdi dir="ltr">{item.reference}</bdi></h5
            >
            {@render datesFor(item)}
          </div>
          <Button
            variant="quiet"
            size="control"
            class="ms-auto text-red-darkest"
            disabled={locked &&
              !(operation === "revoke" && pending?.didWrite === item.didWrite)}
            loading={operation === "revoke" &&
              pending?.didWrite === item.didWrite}
            aria-label={`${m.sessions_revoke()} · ${item.reference}`}
            onclick={() => (confirmation = item)}>{m.sessions_revoke()}</Button
          >
        </li>
      {:else}
        <li class="pt-3 text-sm text-ink-light">{m.sessions_empty()}</li>
      {/each}
    </ul>
  </section>
  <div class="grid gap-3 border-t border-sky-lighter pt-5">
    <p class="text-sm text-ink-light">{m.sessions_all_detail()}</p>
    <Button
      variant="neutral"
      size="control"
      class="
        text-red-darkest
        md:justify-self-end
      "
      disabled={locked}
      onclick={() => (confirmation = "all")}>{m.sessions_all()}</Button
    >
  </div>
  <Dialog
    internal
    open={!!confirmation}
    rootProps={{
      onOpenChange: (open) => {
        if (!open) confirmation = undefined;
      },
    }}
    {dir}
    title={confirmation === "all" ? m.sessions_all() : m.sessions_revoke()}
    description={confirmation && confirmation !== "all"
      ? m.sessions_revoke_detail({
          reference: confirmation.reference,
          date: dates.format(new Date(confirmation.startedAt)),
        })
      : m.sessions_all_detail()}
    closeLabel={m.workspace_dialog_close()}
  >
    {#snippet footer()}
      <Button
        variant="neutral"
        size="control"
        onclick={() => (confirmation = undefined)}
        >{m.project_create_cancel()}</Button
      >
      <Button variant="danger" size="control" onclick={confirm}
        >{m.auth_confirm()}</Button
      >
    {/snippet}
  </Dialog>
{:else if sessions.isPending && !showRetry}
  <div role="status" class="grid gap-3">
    <span class="sr-only">{m.selector_loading()}</span>
    <Skeleton class="h-36 w-full" />
    <Skeleton class="h-24 w-full" />
  </div>
{/if}
