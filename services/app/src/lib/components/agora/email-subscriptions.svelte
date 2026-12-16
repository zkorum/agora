<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import type { Client } from "#lib/api/generated/client/index.js";
  import {
    postApiV1EmailSettingsOutcome,
    postApiV1EmailSettingsRead,
    postApiV1EmailSettingsSave,
  } from "#lib/api/generated/sdk.gen.js";
  import type {
    PostApiV1EmailSettingsReadData,
    PostApiV1EmailSettingsSaveData,
  } from "#lib/api/generated/types.gen.js";
  import { readPrivatePage } from "#lib/api/private-page.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import { confirmWrite } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import Button from "$ui/shared/button.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  type Read = PostApiV1EmailSettingsReadData["body"];
  type Change = PostApiV1EmailSettingsSaveData["body"]["change"];
  let {
    client,
    userId,
    target,
    verifyHref,
    onverify,
  }: {
    client: Client;
    userId: string;
    target: Read["target"];
    verifyHref?: string;
    onverify?: () => void;
  } = $props();
  const cache = useQueryClient();
  const lifetime = new AbortController();
  onDestroy(() => {
    lifetime.abort();
  });
  const { signal } = lifetime;
  let group = $state<string>();
  let search = $state("");
  let filter = $state<Read["filter"]>("all");
  let saving = $state.raw<Change | "check">();
  const busy = $derived(saving !== undefined);
  let pending = $state<string>();
  let notice = $state("");

  function saveState(action: Change) {
    const loading =
      saving !== "check" &&
      saving?.kind === action.kind &&
      (action.kind === "global" ||
        (saving.kind !== "global" &&
          saving.key === action.key &&
          saving.value === action.value));
    return { loading, disabled: !loading && (busy || !!pending) };
  }

  const request = $derived({
    target: group ? { kind: "group", projectKey: group } : target,
    language: displayLanguageCode(getLocale()),
    filter,
    search,
  } satisfies Read);
  function firstCursor(): string | undefined {
    return undefined;
  }
  const settings = createInfiniteQuery(() => {
    const body = request;
    return {
      ...safeReadRetry,
      queryKey: ["email-settings", userId, body],
      initialPageParam: firstCursor(),
      queryFn: async ({ pageParam, signal, queryKey }) =>
        readPrivatePage({
          client: cache,
          queryKey,
          signal,
          read: async () =>
            (
              await postApiV1EmailSettingsRead({
                client,
                body: { ...body, cursor: pageParam },
                signal,
                throwOnError: true,
              })
            ).data,
        }),
      getNextPageParam: (last) => last.next,
    };
  });
  const pages = $derived(settings.data?.pages);
  const showRetry = $derived(showReadRetry(settings));
  const account = $derived(pages?.[0]);
  const items = $derived(pages?.flatMap((page) => page.items) ?? []);
  const labels = $derived({
    on: m.project_create_dynamic_translation_on(),
    off: m.project_create_dynamic_translation_off(),
    inherit: m.email_follow_project(),
    all: m.resources_filter_all(),
  });
  async function save(change?: Change) {
    if (busy || (!change && !pending)) return;
    const resume =
      change?.kind === "global"
        ? !change.paused
        : change?.value === "on" && !!account?.paused;
    if (resume && !window.confirm(m.email_resume_confirm())) return;
    if (
      change?.kind === "project" &&
      change.value === "unsubscribe" &&
      !window.confirm(m.email_unsubscribe_project())
    )
      return;
    const reference = pending ?? crypto.randomUUID();
    saving = change ?? "check";
    notice = "";
    try {
      const confirmed = await confirmWrite({
        signal,
        onReadError: () => {
          notice = m.settings_change_unconfirmed();
        },
        write: change
          ? async () =>
              await postApiV1EmailSettingsSave({
                client,
                signal,
                throwOnError: true,
                body: { reference, target: request.target, change, resume },
              })
          : undefined,
        read: async () =>
          (
            await postApiV1EmailSettingsOutcome({
              client,
              signal,
              throwOnError: true,
              body: { reference },
            })
          ).data.confirmed,
      });
      if (signal.aborted) return;
      pending = confirmed ? undefined : reference;
      notice = confirmed ? m.email_done() : m.settings_change_unconfirmed();
      await cache.invalidateQueries({ queryKey: ["email-settings", userId] });
    } catch {
      notice = m.settings_change_unconfirmed();
    } finally {
      saving = undefined;
    }
  }
  function show(key?: string) {
    group = key;
    search = "";
    filter = "all";
    notice = "";
  }
</script>

<div class="grid min-w-0 gap-4">
  {#if target.kind === "account"}
    {#if group}
      <Button
        variant="neutral"
        onclick={() => {
          show();
        }}>{m.participant_activity_back()}</Button
      >
    {:else if account}
      {@const change = {
        kind: "global",
        paused: !account.paused,
      } satisfies Change}
      <Button
        variant="neutral"
        {...saveState(change)}
        onclick={() => void save(change)}
        >{account.paused ? m.email_resume() : m.email_pause()}</Button
      >
    {/if}
    <SearchField
      label={m.history_search()}
      maxlength={200}
      bind:value={search}
    />
    <div class="flex flex-wrap gap-2">
      {#each ["all", "on", "off"] as const as option (option)}
        <Button
          variant={filter === option ? "solid" : "neutral"}
          aria-pressed={filter === option}
          onclick={() => (filter = option)}>{labels[option]}</Button
        >
      {/each}
    </div>
  {/if}
  {#if notice}<p role="status">{notice}</p>{/if}
  {#if pending}<Button
      variant="neutral"
      loading={saving === "check"}
      disabled={busy && saving !== "check"}
      onclick={() => void save()}>{m.auth_retry()}</Button
    >{/if}
  {#if account && !account.verified && verifyHref}
    <Button variant="neutral" href={verifyHref} onclick={onverify}
      >{m.participant_email_verify_for_updates()}</Button
    >
  {/if}
  {#if account && !items.length}<p
      >{target.kind === "account"
        ? m.settings_email_empty()
        : m.email_unavailable()}</p
    >{/if}
  {#each items as item (item.key)}
    <article class="grid gap-2 border-b border-sky-lighter pb-4">
      <h3 class="font-semibold" dir="auto">{item.title}</h3>
      {#if !item.activity}<p class="text-sm text-ink-light"
          >{m.email_project_default()}</p
        >{/if}
      {#if !item.available}<p>{m.email_unavailable()}</p>{/if}
      <div class="flex flex-wrap gap-2">
        {#each ["on", "off"] as const as value (value)}
          {@const change = item.activity
            ? ({ kind: "activity", key: item.key, value } satisfies Change)
            : ({ kind: "project", key: item.key, value } satisfies Change)}
          {@const state = saveState(change)}
          <Button
            variant={item.choice === value ? "solid" : "neutral"}
            aria-pressed={item.choice === value}
            loading={state.loading}
            disabled={state.disabled ||
              (value === "on" && (!item.available || !account?.verified))}
            onclick={() => void save(change)}>{labels[value]}</Button
          >
        {/each}
        {#if item.activity}
          {@const change = {
            kind: "activity",
            key: item.key,
            value: "inherit",
          } satisfies Change}
          <Button
            variant={item.choice === "inherit" ? "solid" : "neutral"}
            aria-pressed={item.choice === "inherit"}
            {...saveState(change)}
            onclick={() => void save(change)}
            >{labels.inherit}{item.choice === "inherit"
              ? ` (${item.enabled ? labels.on : labels.off})`
              : ""}</Button
          >
        {:else}
          {@const change = {
            kind: "project",
            key: item.key,
            value: "unsubscribe",
          } satisfies Change}
          {#if target.kind === "account"}<Button
              variant="neutral"
              onclick={() => {
                show(item.key);
              }}>{m.project_create_conversations()}</Button
            >{/if}
          <Button
            variant="neutral"
            {...saveState(change)}
            onclick={() => void save(change)}
            >{m.email_unsubscribe_project()}</Button
          >
        {/if}
      </div>
    </article>
  {/each}
  {#if settings.isPending && !showRetry}
    <div
      role="progressbar"
      aria-label={m.settings_email_updates()}
      class="grid gap-3"
    >
      <Skeleton class="h-5 w-2/3" />
      <Skeleton class="h-10 w-36 max-w-full" />
    </div>
  {/if}
  <InfiniteScroll
    more={settings.hasNextPage}
    busy={settings.isFetching}
    loadingMore={settings.isFetchingNextPage}
    failed={showRetry}
    loadMore={() => {
      if (
        !settings.data ||
        (settings.isError && !settings.isFetchNextPageError)
      )
        void settings.refetch();
      else void settings.fetchNextPage();
    }}
  />
</div>
