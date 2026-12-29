<script lang="ts">
  import {
    createInfiniteQuery,
    type InfiniteData,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import type { Client } from "#lib/api/generated/client/index.js";
  import {
    postApiV1EmailSettingsOutcome,
    postApiV1EmailSettingsRead,
    postApiV1EmailSettingsSave,
  } from "#lib/api/generated/sdk.gen.js";
  import type {
    PostApiV1EmailSettingsReadData,
    PostApiV1EmailSettingsReadResponse,
    PostApiV1EmailSettingsSaveData,
  } from "#lib/api/generated/types.gen.js";
  import { readPrivatePage } from "#lib/api/private-page.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import { confirmWrite } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import Button from "$ui/shared/button.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import SearchForm from "$ui/shared/search-form.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import Spinner from "$ui/shared/spinner.svelte";
  import type { SegmentedControlItem } from "$ui/shared/view-types.js";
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
  let draft = $state("");
  let search = $state("");
  let filter = $state<Read["filter"]>("all");
  let saving = $state.raw<Change | "check">();
  const busy = $derived(saving !== undefined);
  let pending = $state<string>();
  let notice = $state("");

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
    const queryKey: [string, string, Read] = ["email-settings", userId, body];
    return {
      ...safeReadRetry,
      queryKey,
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
      // Keep the account switch mounted across searches, never the old results.
      placeholderData: (previous, previousQuery) =>
        body.target.kind === "account" &&
        previousQuery?.queryKey[1] === userId &&
        previousQuery.queryKey[2].target.kind === "account"
          ? previous
          : undefined,
    };
  });
  const account = $derived(settings.data?.pages[0]);
  const paused = $derived(
    saving !== "check" && saving?.kind === "global"
      ? saving.paused
      : (account?.paused ?? false),
  );
  const pages = $derived(
    settings.isPlaceholderData ? undefined : settings.data?.pages,
  );
  const showRetry = $derived(showReadRetry(settings));
  const items = $derived(pages?.flatMap((page) => page.items) ?? []);
  const empty = $derived(
    !!pages && !items.length && !settings.hasNextPage && !showRetry,
  );
  const filtered = $derived(filter !== "all" || search !== "");
  const emptyAccount = $derived(
    empty && request.target.kind === "account" && !filtered,
  );
  const labels = $derived({
    on: m.project_create_dynamic_translation_on(),
    off: m.project_create_dynamic_translation_off(),
    inherit: m.email_follow_project(),
    all: m.resources_filter_all(),
  });
  async function save(change?: Change) {
    if (busy || (change && pending) || (!change && !pending)) return;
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
      const queries = { queryKey: ["email-settings", userId] };
      if (confirmed && (change?.kind === "global" || resume)) {
        const confirmedPaused =
          change?.kind === "global" ? change.paused : false;
        cache.setQueriesData<InfiniteData<PostApiV1EmailSettingsReadResponse>>(
          queries,
          (data) =>
            data && {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                paused: confirmedPaused,
              })),
            },
        );
      }
      await cache.invalidateQueries(queries);
    } catch {
      notice = m.settings_change_unconfirmed();
    } finally {
      saving = undefined;
    }
  }
  function show(key?: string) {
    group = key;
    draft = "";
    search = "";
    filter = "all";
    notice = "";
  }
</script>

<div class="grid min-w-0 grid-cols-1 gap-4">
  {#if target.kind === "account" && group}
    <Button
      variant="neutral"
      onclick={() => {
        show();
      }}>{m.participant_activity_back()}</Button
    >
  {/if}
  {#if account?.paused === true || (target.kind === "account" && !group && (showRetry || account))}
    <SettingRow
      icon="mail"
      title={m.email_pause()}
      description={m.email_pause_hint()}
      disabled={!account}
      bind:checked={
        () => paused,
        (next: boolean) => void save({ kind: "global", paused: next })
      }
      switchProps={{
        "aria-disabled": !account || busy || !!pending,
        "aria-busy": busy,
      }}
    />
  {/if}
  {#if target.kind === "account"}
    {#if !!group || filtered || !!draft || (account && !emptyAccount)}
      <div class="flex min-w-0 flex-wrap items-center gap-3">
        <SearchForm
          label={group ? m.participant_project_search() : m.history_search()}
          maxlength={200}
          bind:value={draft}
          onsubmit={() => {
            search = draft.trim();
          }}
        />
        <SegmentedControl
          appearance="filter"
          label={m.collection_filter()}
          rootProps={{ dir: getTextDirection() }}
          value={filter}
          items={[
            { value: "all", label: labels.all },
            { value: "on", label: labels.on },
            { value: "off", label: labels.off },
          ]}
          onchange={(value: string) => {
            if (value === "all" || value === "on" || value === "off")
              filter = value;
          }}
        />
      </div>
    {/if}
  {/if}
  {#if notice}<p role="status">{notice}</p>{/if}
  {#if pending}<Button
      class="justify-self-start"
      variant="neutral"
      loading={saving === "check"}
      disabled={busy && saving !== "check"}
      onclick={() => void save()}>{m.auth_retry()}</Button
    >{/if}
  {#if account && !account.verified && verifyHref}
    <Button
      variant="neutral"
      size="control"
      class="min-h-11 wrap-anywhere whitespace-normal"
      href={verifyHref}
      onclick={onverify}>{m.participant_email_verify_for_updates()}</Button
    >
  {/if}
  {#if emptyAccount}
    <div
      class="grid justify-items-center gap-2 py-8 text-center text-ink-light"
    >
      <span class="mb-1 icon-[lucide--bell] size-8" aria-hidden="true"></span>
      <h3 class="text-base font-semibold text-ink-dark">
        {m.settings_email_none()}
      </h3>
      <p class="max-w-sm text-sm">{m.settings_email_none_hint()}</p>
    </div>
  {:else if empty}
    <p role="status" class="py-4 text-center text-sm text-ink-light">
      {target.kind === "account"
        ? m.settings_email_empty()
        : m.email_unavailable()}
    </p>
  {/if}
  {#each items as item (item.key)}
    {@const choice =
      !item.activity && item.choice === "inherit" ? "off" : item.choice}
    {@const canEnable = item.available && account?.verified}
    {@const savingValue =
      saving !== "check" &&
      saving?.kind === (item.activity ? "activity" : "project") &&
      saving.key === item.key
        ? saving.value
        : undefined}
    <article
      class="
        @container grid min-w-0 grid-cols-1 gap-2 border-b border-sky-lighter
        pb-4 wrap-anywhere
      "
    >
      <h3 class="font-semibold" dir="auto">{item.title}</h3>
      {#if !item.activity}<p class="text-sm text-ink-light"
          >{m.email_project_default()}</p
        >{/if}
      {#if !item.available}<p>{m.email_unavailable()}</p>{/if}
      <SegmentedControl
        label={item.title}
        value={choice}
        rootProps={{
          dir: getTextDirection(),
          readonly: busy || !!pending,
          "aria-busy":
            savingValue !== undefined && savingValue !== "unsubscribe",
          class: [
            "justify-center [&_button]:max-w-full [&_button]:whitespace-normal pointer-coarse:[&_button]:min-h-11",
            item.activity && "@max-md:rounded-2xl",
          ],
        }}
        items={[
          {
            value: "on",
            label: labels.on,
            disabled: choice !== "on" && !canEnable,
          },
          { value: "off", label: labels.off },
          ...(item.activity
            ? [
                {
                  value: "inherit",
                  label:
                    choice === "inherit"
                      ? `${labels.inherit} (${item.enabled ? labels.on : labels.off})`
                      : labels.inherit,
                },
              ]
            : []),
        ]}
        onchange={(value: string) => {
          if (value === "on" && !canEnable) return;
          if (value === "on" || value === "off")
            void save({
              kind: item.activity ? "activity" : "project",
              key: item.key,
              value,
            });
          else if (item.activity && value === "inherit")
            void save({ kind: "activity", key: item.key, value });
        }}
      >
        {#snippet itemContent(option: SegmentedControlItem)}
          {#if savingValue === option.value}
            <Spinner />
          {:else if choice === option.value}
            <span
              class="icon-[lucide--check] size-4 shrink-0"
              aria-hidden="true"
            ></span>
          {/if}
          <span class="min-w-0 wrap-anywhere">{option.label}</span>
        {/snippet}
      </SegmentedControl>
      {#if !item.activity}
        <div
          class="
            flex flex-wrap gap-2
            [&_button]:h-auto [&_button]:min-h-8 [&_button]:max-w-full
            [&_button]:py-1 [&_button]:whitespace-normal
            pointer-coarse:[&_button]:min-h-11
          "
        >
          {#if target.kind === "account"}<Button
              variant="neutral"
              size="sm"
              onclick={() => {
                show(item.key);
              }}>{m.project_create_conversations()}</Button
            >{/if}
          <Button
            variant="neutral"
            size="sm"
            loading={savingValue === "unsubscribe"}
            disabled={savingValue !== "unsubscribe" && (busy || !!pending)}
            onclick={() =>
              void save({
                kind: "project",
                key: item.key,
                value: "unsubscribe",
              })}>{m.email_unsubscribe_project()}</Button
          >
        </div>
      {/if}
    </article>
  {/each}
  {#if (settings.isPending || settings.isPlaceholderData) && !showRetry}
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
    more={!settings.isPlaceholderData && settings.hasNextPage}
    busy={settings.isFetching}
    loadingMore={settings.isFetchingNextPage}
    failed={showRetry}
    loadMore={() => {
      if (!pages || (settings.isError && !settings.isFetchNextPageError))
        void settings.refetch();
      else void settings.fetchNextPage();
    }}
  />
</div>
