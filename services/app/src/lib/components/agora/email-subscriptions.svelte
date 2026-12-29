<script lang="ts">
  import {
    createInfiniteQuery,
    type InfiniteData,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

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
  import { collectionFilter } from "$ui/shared/collection-filter.js";
  import CollectionFilters from "$ui/shared/collection-filters.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import SearchForm from "$ui/shared/search-form.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import Spinner from "$ui/shared/spinner.svelte";
  import type { SegmentedControlItem } from "$ui/shared/view-types.js";
  type Read = PostApiV1EmailSettingsReadData["body"];
  type Choice = PostApiV1EmailSettingsReadResponse["items"][number]["choice"];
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
  const id = $props.id();
  interface ListState {
    draft: string;
    search: string;
    filter: Read["filter"];
    expanded: SvelteSet<string>;
  }
  function newList(): ListState {
    return { draft: "", search: "", filter: "all", expanded: new SvelteSet() };
  }
  const accountList = $state(newList());
  let group = $state<{ projectKey: string; list: ListState }>();
  const list = $derived(group?.list ?? accountList);
  let saving = $state.raw<Change | "check">();
  const busy = $derived(saving !== undefined);
  interface Submission {
    reference: string;
    change: Change;
    resume: boolean;
  }
  let pending = $state.raw<Submission>();
  let notice = $state("");

  const request = $derived({
    target: group ? { kind: "group", projectKey: group.projectKey } : target,
    language: displayLanguageCode(getLocale()),
    filter: list.filter,
    search: list.search,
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
  const standalone = $derived(
    target.kind === "activity" || target.kind === "project",
  );
  const empty = $derived(
    !!pages && !items.length && !settings.hasNextPage && !showRetry,
  );
  const filtered = $derived(list.filter !== "all" || list.search !== "");
  const emptyAccount = $derived(
    empty && request.target.kind === "account" && !filtered,
  );
  const labels = $derived({
    on: m.email_updates_on(),
    off: m.email_updates_off(),
    inherit: m.email_follow_project(),
  });
  function applyConfirmed({
    page,
    submission: { change, resume },
  }: {
    page: PostApiV1EmailSettingsReadResponse;
    submission: Submission;
  }): PostApiV1EmailSettingsReadResponse {
    if (change.kind === "global") return { ...page, paused: change.paused };
    if (change.value === "inherit") return page;
    const choice = change.value === "unsubscribe" ? "off" : change.value;
    return {
      ...page,
      paused: resume ? false : page.paused,
      items: page.items.map((item) =>
        item.key === change.key &&
        item.activity === (change.kind === "activity")
          ? { ...item, choice, enabled: choice === "on" }
          : item,
      ),
    };
  }
  async function save(change?: Change) {
    if (busy || (change && pending)) return;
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
    const submission = change
      ? { reference: crypto.randomUUID(), change, resume }
      : pending;
    if (!submission) return;
    const { reference } = submission;
    const owner = userId;
    const isCurrent = () => !signal.aborted && userId === owner;
    const queries = { queryKey: ["email-settings", owner] };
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
      if (!isCurrent()) return;
      pending = confirmed ? undefined : submission;
      notice = confirmed ? m.email_done() : m.settings_change_unconfirmed();
      if (
        confirmed &&
        (submission.change.kind === "global" ||
          submission.change.value !== "inherit")
      ) {
        await cache.cancelQueries(queries);
        if (!isCurrent()) return;
        cache.setQueriesData<InfiniteData<PostApiV1EmailSettingsReadResponse>>(
          queries,
          (data) =>
            data && {
              ...data,
              pages: data.pages.map((page) =>
                applyConfirmed({ page, submission }),
              ),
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
  function triggerId(key: string) {
    return `${id}-subscription-${key}`;
  }
  async function show(projectKey?: string) {
    const origin = group?.projectKey;
    group = projectKey ? { projectKey, list: newList() } : undefined;
    notice = "";
    await tick();
    const control = document.getElementById(
      origin ? triggerId(origin) : `${id}-back`,
    );
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: "nearest" });
  }
</script>

<div class="grid min-w-0 grid-cols-1 gap-4">
  {#if target.kind === "account" && group}
    <Button id={`${id}-back`} variant="neutral" onclick={() => void show()}
      >{m.participant_activity_back()}</Button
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
    {#if !!group || filtered || !!list.draft || (account && !emptyAccount)}
      <div class="flex min-w-0 flex-wrap items-center gap-3">
        <SearchForm
          label={group ? m.participant_project_search() : m.history_search()}
          maxlength={200}
          bind:value={list.draft}
          onsubmit={() => {
            list.search = list.draft.trim();
          }}
        />
        <CollectionFilters
          filters={[
            collectionFilter({
              label: m.collection_status(),
              value: list.filter,
              items: [
                { value: "all", label: m.resources_filter_all() },
                { value: "on", label: labels.on },
                { value: "off", label: labels.off },
              ],
              onchange: (next) => {
                list.filter = next;
              },
            }),
          ]}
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
    {@const current =
      choice === "inherit"
        ? m.email_updates_inherited({
            status: item.enabled ? labels.on : labels.off,
          })
        : labels[choice]}
    {#snippet controls()}
      {@const canEnable = item.available && account?.verified}
      {@const savingValue =
        saving !== "check" &&
        saving?.kind === (item.activity ? "activity" : "project") &&
        saving.key === item.key
          ? saving.value
          : undefined}
      {@const options = [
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
                label: choice === "inherit" ? current : labels.inherit,
              } satisfies SegmentedControlItem<Choice>,
            ]
          : []),
      ] satisfies SegmentedControlItem<Choice>[]}
      <div class="grid min-w-0 grid-cols-1 gap-2 wrap-anywhere">
        {#if !item.activity}<p class="text-sm text-ink-light"
            >{m.email_project_default()}</p
          >{/if}
        {#if standalone && !item.available}<p>{m.email_unavailable()}</p>{/if}
        <SegmentedControl
          appearance="list"
          label={item.title}
          value={choice}
          rootProps={{
            dir: getTextDirection(),
            readonly: busy || !!pending,
            "aria-busy":
              savingValue !== undefined && savingValue !== "unsubscribe",
          }}
          items={options}
          onchange={(value: Choice) => {
            if (value === "on" && !canEnable) return;
            if (item.activity)
              void save({ kind: "activity", key: item.key, value });
            else if (value !== "inherit")
              void save({ kind: "project", key: item.key, value });
          }}
        >
          {#snippet itemContent(option: SegmentedControlItem<Choice>)}
            <span class="min-w-0">{option.label}</span>
            {#if savingValue === option.value}
              <Spinner />
            {/if}
          {/snippet}
        </SegmentedControl>
        {#if !item.activity}
          <div class="flex flex-wrap gap-2">
            {#if target.kind === "account"}<Button
                variant="outline"
                size="control"
                onclick={() => void show(item.key)}
                ><span class="whitespace-normal"
                  >{m.project_create_conversations()}</span
                ></Button
              >{/if}
            <Button
              variant="quiet"
              size="control"
              loading={savingValue === "unsubscribe"}
              disabled={savingValue !== "unsubscribe" && (busy || !!pending)}
              onclick={() =>
                void save({
                  kind: "project",
                  key: item.key,
                  value: "unsubscribe",
                })}
              ><span class="whitespace-normal"
                >{m.email_unsubscribe_project()}</span
              ></Button
            >
          </div>
        {/if}
      </div>
    {/snippet}
    {#if standalone}
      {@render controls()}
    {:else}
      <article class="min-w-0 border-b border-sky-lighter pb-2">
        <Disclosure
          variant="row"
          heading="h3"
          triggerId={triggerId(item.key)}
          label={item.title}
          bind:open={
            () => list.expanded.has(item.key),
            (open: boolean) => {
              if (open) list.expanded.add(item.key);
              else list.expanded.delete(item.key);
            }
          }
        >
          {#snippet summary()}
            {current}
            {#if !item.available}
              <span class="block font-medium text-ink-dark"
                >{m.email_unavailable()}</span
              >
            {/if}
          {/snippet}
          {@render controls()}
        </Disclosure>
      </article>
    {/if}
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
