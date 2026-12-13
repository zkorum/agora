<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, untrack } from "svelte";

  import { refreshActivityReports } from "#lib/api/activity-report-cache.js";
  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { participationSettingsOptions } from "#lib/api/published-mapping-setup.js";
  import {
    type ResultsVisibility,
    resultsVisibilityOptions,
    saveResultsVisibility,
    type VisibilityMethod,
  } from "#lib/api/results-visibility.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Select from "$ui/shared/select.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import type { SelectItem } from "$ui/shared/view-types.js";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    getPublishedPreviewSettings,
    getPublishedSettingsOpening,
  } from "./published-preview-settings.svelte.js";
  import {
    visibilityLabel,
    visibilityQuestion,
  } from "./published-result-review.js";

  let {
    conversationSlugId,
    method,
    stageForPreview = false,
  }: {
    conversationSlugId: string;
    method: VisibilityMethod;
    stageForPreview?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const options = $derived(
    resultsVisibilityOptions({
      method,
      client: session.client,
      getUserId: () => session.userId,
      conversationSlugId,
      onSessionError: session.reportSessionError,
    }),
  );
  const key = $derived(options.queryKey);
  const query = createQuery(() => options);
  const gathering = $derived(method === "gathering");
  const qv = $derived(method === "qv");
  const question = $derived(visibilityQuestion(method));
  const choices: readonly ResultsVisibility[] = [
    "everyone",
    "while_closed",
    "facilitators_only",
  ];
  const items = $derived<readonly SelectItem<ResultsVisibility>[]>(
    choices
      .filter((value) => !qv || value !== "everyone")
      .map((value) => ({ value, label: visibilityLabel({ method, value }) })),
  );
  const saved = $derived(
    query.data?.kind === "standalone" &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data.visibility
      : undefined,
  );
  const opening = untrack(() => stageForPreview)
    ? getPublishedSettingsOpening()
    : undefined;
  const kept = opening ? getPublishedPreviewSettings().visibility : undefined;
  const visit = opening ? getActivityPreviewVisit() : undefined;
  // Observe the parent Settings read for moderation locks without starting
  // another request or changing the standalone Gathering Analysis control.
  const access = opening
    ? createQuery(() => ({
        ...participationSettingsOptions({
          client: session.client,
          getUserId: () => session.userId,
          conversationSlugId,
          locale: getDisplayLocale(),
          onSessionError: session.reportSessionError,
        }),
        enabled: false,
      }))
    : undefined;
  let selected = $state<ResultsVisibility | undefined>(kept?.current?.value);
  let expected = $state<ResultsVisibility | undefined>(kept?.current?.expected);
  let editing = $state(!!kept?.current);
  let busy = $state(false);
  let unknown = $state(false);
  let failed = $state(false);
  let mounted = true;
  const disabled = $derived(
    busy ||
      unknown ||
      query.isError ||
      visit?.publishedBusy === true ||
      (access !== undefined &&
        (access.isError ||
          access.data === "unavailable" ||
          access.data?.isLocked !== false)),
  );
  const dirty = $derived(selected !== kept?.current?.value);
  if (opening && kept)
    onDestroy(
      opening.register({
        dirty: () => dirty,
        busy: () => false,
        canKeep: () => !dirty || (!!saved && !disabled),
        keep: () => {
          if (dirty)
            kept.set(
              selected && expected ? { expected, value: selected } : undefined,
            );
        },
      }),
    );
  onDestroy(() => {
    mounted = false;
  });

  async function checkSaved() {
    const activeKey = key;
    const isActive = () => mounted && activeKey === key;
    const reportScope = { method, conversationSlugId };
    try {
      // A read started before the save cannot confirm the write's outcome.
      await cache.cancelQueries({ queryKey: activeKey, exact: true });
      if (!isActive()) return;
      const { data } = await query.refetch({ throwOnError: true });
      if (!isActive()) return;
      unknown = false;
      failed = data?.kind !== "standalone" || data.visibility !== selected;
      if (!failed) {
        selected = undefined;
        expected = undefined;
        editing = false;
      } else if (data?.kind === "standalone") {
        expected = data.visibility;
      }
      await refreshActivityReports({ ...reportScope, cache, mode: "reset" });
    } catch {
      // An uncertain write stays in check-only mode until a read succeeds.
    }
  }

  async function saveFromAnalysis() {
    if (opening || !gathering) return;
    const { client, userId } = session;
    const previous = expected;
    const visibility = selected;
    if (!client || !userId || !previous || !visibility || busy || unknown)
      return;
    const reportScope = { method, conversationSlugId };
    const activeKey = key;
    const isActive = () => mounted && activeKey === key;
    busy = true;
    failed = false;
    try {
      const data = await saveResultsVisibility({
        method: reportScope.method,
        client,
        body: {
          conversationSlugId: reportScope.conversationSlugId,
          expected: previous,
          visibility,
        },
      });
      if (isActive()) {
        await cache.cancelQueries({ queryKey: activeKey, exact: true });
        if (isActive()) {
          cache.setQueryData(activeKey, data);
          selected = undefined;
          expected = undefined;
          editing = false;
        }
      }
      // Revalidate this activity even if Settings closed during the save.
      await refreshActivityReports({ ...reportScope, cache, mode: "reset" });
    } catch (error) {
      if (!isActive()) return;
      session.reportSessionError(error);
      unknown = isUncertainWrite(error);
      if (unknown || hasHttpStatus(error, 409)) await checkSaved();
      else failed = true;
    } finally {
      if (isActive()) busy = false;
    }
  }
</script>

{#if saved && gathering && !editing}
  <div class="flex flex-wrap items-center gap-2">
    <span>
      {m.gathering_response_visibility_label({
        visibility: items.find(({ value }) => value === saved)?.label ?? "",
      })}
    </span>
    <Button variant="quiet" {disabled} onclick={() => (editing = true)}
      >{m.gathering_response_visibility_change()}</Button
    >
  </div>
{:else if saved}
  <div
    role="group"
    aria-label={question}
    class="grid justify-items-start gap-2"
  >
    <Select
      type="single"
      variant="field"
      dir={getTextDirection()}
      label={question}
      hint={qv ? m.qv_tally_visibility_help() : undefined}
      placeholder={question}
      {items}
      value={selected ?? saved}
      {disabled}
      onValueChange={(next: ResultsVisibility | undefined) => {
        if (disabled || !next || (qv && next === "everyone")) return;
        const baseline = expected ?? saved;
        selected = next === baseline ? undefined : next;
        expected = selected ? baseline : undefined;
        failed = false;
      }}
    />
    {#if gathering && selected !== undefined && ((selected === "everyone" && saved !== "everyone") || (selected === "while_closed" && saved === "facilitators_only"))}
      <p>{m.gathering_response_visibility_existing()}</p>
    {/if}
    {#if !opening && gathering && selected && selected !== saved && !unknown}
      <Button
        variant="neutral"
        disabled={query.isError}
        loading={busy}
        onclick={() => void saveFromAnalysis()}
        >{m.conversation_settings_save()}</Button
      >
    {/if}
    {#if failed}<p role="status">{m.authoring_action_failed()}</p>{/if}
  </div>
{:else if query.isPending}
  <Skeleton class="h-16 w-full rounded-xl" />
{/if}
{#if unknown}
  <p role="status">{m.project_settings_save_unconfirmed()}</p>
{/if}
{#if unknown || query.isError}
  <Button
    variant="neutral"
    loading={query.isFetching}
    onclick={() => void (unknown ? checkSaved() : query.refetch())}
    >{m.project_create_check_again()}</Button
  >
{/if}
