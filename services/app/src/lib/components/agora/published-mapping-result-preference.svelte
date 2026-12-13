<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { mappingResultPreferenceOptions } from "#lib/api/published-mapping-setup.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type { ResultInputMode } from "$logic/agora/conversation-settings.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    getPublishedPreviewSettings,
    getPublishedSettingsOpening,
  } from "./published-preview-settings.svelte.js";
  import { inputModeLabel } from "./published-result-review.js";
  import ResultInputModeField from "./result-input-mode-field.svelte";

  let {
    userId,
    conversationSlugId,
  }: { userId: string; conversationSlugId: string } = $props();
  const session = getProjectManagementSession();
  const visit = getActivityPreviewVisit();
  const query = createQuery(() => ({
    ...mappingResultPreferenceOptions({
      client: session.client,
      getUserId: () => session.userId,
      conversationSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
    }),
    refetchInterval: (entry) =>
      entry.state.status === "success" &&
      entry.state.data !== "unavailable" &&
      entry.state.data?.currentResult?.status === "pending"
        ? 3000
        : false,
  }));
  const saved = $derived(
    session.userId === userId &&
      query.data !== "unavailable" &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const kept = getPublishedPreviewSettings().mappingPreference;
  const opening = getPublishedSettingsOpening();
  let edit = $state.raw(kept.current);
  const disabled = $derived(
    saved?.isLocked !== false || visit.publishedBusy || query.isError,
  );
  const dirty = $derived(edit?.inputMode !== kept.current?.inputMode);
  onDestroy(
    opening.register({
      dirty: () => dirty,
      busy: () => false,
      canKeep: () => !dirty || !disabled,
      keep: () => {
        if (dirty) kept.set(edit);
      },
    }),
  );

  // An operational change can have switched just this close. Don't apply the
  // default to it merely because someone pressed Done on unrelated settings.
  const requestedInputMode = $derived(
    saved?.version.scope === "current_and_future"
      ? saved.currentResult?.requestedInputMode
      : undefined,
  );
  function choose(inputMode: ResultInputMode) {
    if (!saved || disabled) return;
    const expected = edit?.expected ?? saved.version;
    edit =
      inputMode === expected.defaultInputMode
        ? undefined
        : {
            expected,
            inputMode,
            requestedInputMode: edit
              ? edit.requestedInputMode
              : requestedInputMode,
          };
  }
  const resultMessage = $derived.by(() => {
    const result = saved?.currentResult;
    if (!result) return "";
    const mode = inputModeLabel(result.servedInputMode);
    switch (result.status) {
      case "pending":
        return m.result_inputs_pending({ mode });
      case "failed":
        return m.result_inputs_failed({ mode });
      case "ready":
        return m.result_inputs_served({ mode });
    }
  });
</script>

<section class="grid gap-3 border-t border-sky-lighter pt-4">
  {#if saved}
    <ResultInputModeField
      dir={getTextDirection()}
      {disabled}
      value={edit?.inputMode ?? saved.version.defaultInputMode}
      switchCurrentResult={(edit?.expected ?? saved.version).scope ===
        "current_and_future"}
      futureOnly
      onchange={choose}
    />
    {#if resultMessage}<p role="status">{resultMessage}</p>{/if}
    {#if !edit && requestedInputMode && requestedInputMode !== saved.version.defaultInputMode}
      <Button
        class="justify-self-start"
        variant="neutral"
        {disabled}
        onclick={() => {
          if (disabled) return;
          edit = {
            expected: saved.version,
            requestedInputMode,
            inputMode: saved.version.defaultInputMode,
          };
        }}
        >{m.linked_picker_apply()} · {inputModeLabel(
          saved.version.defaultInputMode,
        )}</Button
      >
    {:else if edit?.requestedInputMode && edit.requestedInputMode !== edit.expected.defaultInputMode}
      <Button
        class="justify-self-start"
        variant="quiet"
        {disabled}
        onclick={() => (edit = undefined)}>{m.mapping_draft_use_saved()}</Button
      >
    {/if}
  {:else if !query.isError && query.data !== "unavailable"}
    <Skeleton class="h-20 w-full" />
  {/if}
  {#if query.isError}
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button
      class="justify-self-start"
      variant="quiet"
      loading={query.isFetching}
      onclick={() => void query.refetch()}>{m.project_create_retry()}</Button
    >
  {/if}
</section>
