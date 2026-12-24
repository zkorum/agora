<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { refreshReaderLanguages } from "#lib/api/activity-report-cache.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import {
    getSpokenLanguageItems,
    type SpokenLanguagePreferences,
  } from "$logic/agora/spoken-languages.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import Button from "$ui/shared/button.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";

  import type { SupportedSpokenLanguageCodes } from "../../../../../shared/src/languages.js";
  import { getTranslationRequests } from "./translation-requests.svelte.js";

  let {
    preferences,
    locale,
    dir,
  }: {
    preferences: SpokenLanguagePreferences;
    locale: Locale;
    dir: "ltr" | "rtl";
  } = $props();
  const queryClient = useQueryClient();
  const translations = getTranslationRequests();
  const key = $derived([
    "account-spoken-languages",
    preferences.userId,
  ] as const);
  const current = createQuery(() => ({
    queryKey: key,
    queryFn: async ({ signal }) =>
      await preferences.read({
        displayLanguage: displayLanguageCode(locale),
        signal,
      }),
    ...safeReadRetry,
    refetchOnReconnect: true,
    staleTime: 30_000,
    gcTime: 0,
  }));
  const lifetime = new AbortController();
  const active = () => !lifetime.signal.aborted;
  onDestroy(() => {
    lifetime.abort();
  });
  let edits = $state<SupportedSpokenLanguageCodes[]>();
  const selection = $derived(edits ?? [...(current.data ?? [])]);
  const showRetry = $derived(showReadRetry(current));
  const changed = $derived(
    edits !== undefined &&
      (edits.length !== current.data?.length ||
        edits.some((language) => !current.data?.includes(language))),
  );
  let status = $state<"idle" | "saving" | "saved" | "failed">("idle");
  const saving = $derived(status === "saving");

  async function save() {
    if (!changed || !selection.length || saving) return;
    const languages = [...selection];
    status = "saving";
    try {
      await preferences.save({
        languages,
        displayLanguage: displayLanguageCode(locale),
        signal: lifetime.signal,
      });
      if (!active()) return;
      // A background read started before the confirmation must not overwrite
      // the new settings when its older response finally arrives.
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      if (!active()) return;
      queryClient.setQueryData(key, languages);
      void refreshReaderLanguages({
        cache: queryClient,
        userId: preferences.userId,
      });
      translations.notifySpokenLanguagesChanged(preferences.userId);
      edits = undefined;
      status = "saved";
    } catch {
      if (active()) status = "failed";
    }
  }
</script>

{#if current.data}
  <Combobox
    type="multiple"
    {dir}
    label={m.settings_spoken_languages()}
    placeholder={m.language_search()}
    noResultsLabel={m.language_search_empty()}
    triggerProps={{ "aria-label": m.language_search() }}
    hint={m.auth_languages_hint()}
    items={getSpokenLanguageItems(locale)}
    value={selection}
    disabled={saving}
    onValueChange={(next: SupportedSpokenLanguageCodes[] | undefined) => {
      edits = next ?? [];
      status = "idle";
    }}
  />
  {#if changed}
    <div class="mt-4 flex flex-wrap justify-end gap-2">
      <Button
        variant="neutral"
        size="control"
        disabled={saving}
        onclick={() => {
          edits = undefined;
          status = "idle";
        }}>{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        size="control"
        disabled={!selection.length}
        loading={saving}
        onclick={save}>{m.conversation_settings_save()}</Button
      >
    </div>
  {:else if status === "saved"}
    <p
      role="status"
      class="mt-2 flex items-center gap-2 text-sm text-green-darkest"
    >
      <span class="icon-[lucide--check] size-4 shrink-0" aria-hidden="true"
      ></span>
      {m.settings_spoken_languages_saved()}
    </p>
  {/if}
{/if}
{#if showRetry || status === "failed"}
  <p role="alert">{m.auth_request_error()}</p>
  {#if showRetry}<Button
      variant="neutral"
      size="control"
      loading={current.isFetching}
      disabled={saving}
      onclick={() => void current.refetch()}>{m.auth_retry()}</Button
    >{/if}
{:else if current.isPending}
  <LoadingStatus label={m.selector_loading()} />
{/if}
