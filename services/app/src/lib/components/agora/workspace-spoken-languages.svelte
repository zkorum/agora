<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import {
    getSpokenLanguageItems,
    type SpokenLanguagePreferences,
  } from "$logic/agora/spoken-languages.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import Button from "$ui/shared/button.svelte";
  import Combobox from "$ui/shared/combobox.svelte";

  import type { SupportedSpokenLanguageCodes } from "../../../../../shared/src/languages.js";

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
  const changed = $derived(
    edits !== undefined &&
      (edits.length !== current.data?.length ||
        edits.some((language) => !current.data?.includes(language))),
  );
  let saving = $state(false);
  let failed = $state(false);

  async function save() {
    if (!changed || !selection.length || saving) return;
    const languages = [...selection];
    saving = true;
    failed = false;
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
      edits = undefined;
    } catch {
      if (active()) failed = true;
    } finally {
      saving = false;
    }
  }
</script>

{#if current.data}
  <Combobox
    type="multiple"
    {dir}
    label={m.settings_spoken_languages()}
    placeholder={m.selector_search()}
    hint={m.auth_languages_hint()}
    items={getSpokenLanguageItems(locale)}
    value={selection}
    disabled={saving}
    onValueChange={(next: SupportedSpokenLanguageCodes[] | undefined) => {
      edits = next ?? [];
      failed = false;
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
          failed = false;
        }}>{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        size="control"
        disabled={saving || !selection.length}
        onclick={save}>{m.conversation_settings_save()}</Button
      >
    </div>
  {/if}
{/if}
{#if current.isError || failed}
  <p role="alert">{m.auth_request_error()}</p>
  {#if current.isError}<Button
      variant="neutral"
      size="control"
      onclick={() => void current.refetch()}>{m.auth_retry()}</Button
    >{/if}
{:else if current.isPending}
  <p role="status">{m.selector_loading()}</p>
{/if}
