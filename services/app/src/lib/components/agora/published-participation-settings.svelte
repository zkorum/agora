<script lang="ts">
  import { createQuery, replaceEqualDeep } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick } from "svelte";
  import { SvelteURLSearchParams } from "svelte/reactivity";

  import {
    type ParticipationSettings as Settings,
    participationSettingsOptions,
  } from "#lib/api/published-mapping-setup.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import {
    missingContact,
    preferenceChanges,
  } from "./conversation-preferences.js";
  import ConversationPreferences from "./conversation-preferences.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import EmailUpdateSettingsSection from "./email-update-settings-section.svelte";
  import LiveDeletionSection from "./live-deletion-section.svelte";
  import { managementConversationHref } from "./management-navigation.js";
  import { organizationBackLink } from "./organization-navigation.js";
  import ParticipationModeField from "./participation-mode-field.svelte";
  import PreModerationField from "./pre-moderation-field.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivitySurvey from "./published-activity-survey.svelte";
  import PublishedMappingResultPreference from "./published-mapping-result-preference.svelte";
  import {
    changedParticipation,
    override,
  } from "./published-participation-review.js";
  import {
    getPublishedPreviewSettings,
    providePublishedSettingsOpening,
  } from "./published-preview-settings.svelte.js";

  let {
    userId,
    conversationSlugId,
    projectManagementSlugId,
    showMappingResultPreference = false,
    resultsSettings,
  }: {
    userId: string;
    conversationSlugId: string;
    projectManagementSlugId?: string;
    showMappingResultPreference?: boolean;
    resultsSettings?: Snippet;
  } = $props();
  const session = getProjectManagementSession();
  const visit = getActivityPreviewVisit();
  const kept = getPublishedPreviewSettings();
  const opening = providePublishedSettingsOpening();
  const query = createQuery(() =>
    participationSettingsOptions({
      client: session.client,
      getUserId: () => session.userId,
      conversationSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
    }),
  );
  const saved = $derived(
    session.userId === userId &&
      query.data !== "unavailable" &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  let edit = $state.raw(kept.participation.current);
  let message = $state("");
  let open = $state(true);
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const busy = $derived(visit.publishedBusy || opening.busy);
  const dirty = $derived(
    opening.dirty ||
      replaceEqualDeep(kept.participation.current, edit) !==
        kept.participation.current,
  );
  const choiceChanged = $derived(
    !!edit && override(edit.choice) !== override(edit.expected),
  );
  const canStage = $derived(
    saved &&
      !busy &&
      opening.canKeep &&
      (!edit ||
        (!saved.isLocked &&
          !missingContact({
            changes: edit.preferences?.changes,
            defaults: saved.defaults,
          }))),
  );

  function changePreferences(change: Partial<Settings["preferences"]>) {
    if (!saved) return;
    // Each preference starts its own comparison when first edited. A live
    // refresh may have changed another, previously untouched preference.
    const previous = edit?.preferences;
    const expected = { ...saved.preferences };
    if (previous?.changes.language)
      expected.language = previous.expected.language;
    if (previous?.changes.isIndexed !== undefined)
      expected.isIndexed = previous.expected.isIndexed;
    if (previous?.changes.conversationEmailUpdateEnabledOverride !== undefined)
      expected.conversationEmailUpdateEnabledOverride =
        previous.expected.conversationEmailUpdateEnabledOverride;
    const changes = preferenceChanges({
      expected,
      changes: { ...previous?.changes, ...change },
    });
    edit = changedParticipation({
      expected: edit?.expected ?? saved.choice,
      choice: edit?.choice ?? saved.choice,
      preModeration: edit?.preModeration,
      preferences: Object.keys(changes).length
        ? { expected, changes }
        : undefined,
    });
  }
  function select(mode: Settings["projectParticipationMode"] | undefined) {
    if (!saved) return;
    edit = changedParticipation({
      ...edit,
      expected: choiceChanged && edit ? edit.expected : saved.choice,
      choice:
        mode === undefined
          ? { participationModeSettingsSource: "project_inherited" }
          : {
              participationModeSettingsSource: "conversation_override",
              participationMode: mode,
            },
    });
  }
  function changeApproval(value: boolean | null) {
    if (!saved?.preModeration) return;
    const expected = edit?.preModeration
      ? edit.preModeration.expected
      : saved.preModeration.override;
    edit = changedParticipation({
      expected: edit?.expected ?? saved.choice,
      preferences: edit?.preferences,
      choice: edit?.choice ?? saved.choice,
      preModeration:
        value === expected ? undefined : { expected, override: value },
    });
  }
  function done() {
    if (!canStage) return;
    kept.participation.set(edit);
    opening.keep();
    open = false;
    void close();
  }
  async function close() {
    await tick();
    if (!mounted || session.userId !== userId) return;
    const fromAnalysis =
      page.params.section === "analysis" ||
      page.url.searchParams.get("from") === "analysis";
    const parent = managementConversationHref(
      conversationSlugId,
      fromAnalysis ? "analysis" : undefined,
    );
    const search = new SvelteURLSearchParams(page.url.search);
    search.delete("from");
    search.delete("surveyQuestion");
    search.delete("surveyVersion");
    const queryString = search.toString();
    const fallback =
      fromAnalysis && queryString ? `${parent}?${queryString}` : parent;
    const replace = (href: string) =>
      goto(href, { replace: true, reset: false });
    const previous = organizationBackLink({
      origin: page.state.previousScreen,
      observedPush: true,
      replace,
    });
    try {
      // The global Save and Preview controls live on Setup, not Analysis.
      if (fromAnalysis && visit.publishedDirty)
        await replace(managementConversationHref(conversationSlugId));
      else if (
        previous &&
        [
          parent,
          managementConversationHref(conversationSlugId, "analysis"),
        ].includes(new URL(previous.href).pathname)
      )
        await previous.follow();
      else await replace(fallback);
    } catch {
      open = true;
      message = m.authoring_action_failed();
    }
  }
</script>

<EditorDialog
  bind:open
  {dirty}
  {busy}
  title={m.conversation_settings_title()}
  dir={getTextDirection()}
  closeLabel={m.project_create_cancel()}
  onLocalClose={() => void close()}
>
  {#if query.isError}
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button
      variant="neutral"
      loading={query.isFetching}
      onclick={() => void query.refetch()}>{m.project_create_retry()}</Button
    >
  {/if}
  {#if saved}
    <div class="grid gap-4">
      <ParticipationModeField
        dir={getTextDirection()}
        disabled={saved.isLocked || busy}
        projectDefault={saved.projectParticipationMode}
        value={override(choiceChanged && edit ? edit.choice : saved.choice)}
        onchange={select}
      />
      <ConversationPreferences
        defaults={saved.defaults}
        value={{ ...saved.preferences, ...edit?.preferences?.changes }}
        disabled={saved.isLocked || busy}
        onchange={changePreferences}
      />
      {#if saved.preModeration}
        <PreModerationField
          value={edit?.preModeration
            ? edit.preModeration.override
            : saved.preModeration.override}
          projectDefault={saved.preModeration.projectDefault}
          disabled={saved.isLocked || busy}
          onchange={changeApproval}
        />
      {/if}
      {#if showMappingResultPreference}
        <PublishedMappingResultPreference {conversationSlugId} {userId} />
      {/if}
      {@render resultsSettings?.()}
      <PublishedActivitySurvey {userId} {conversationSlugId} />
      {#if projectManagementSlugId}
        <EmailUpdateSettingsSection
          id="email-updates"
          disabled={busy}
          scope={{ projectManagementSlugId, conversationSlugId }}
        />
        <LiveDeletionSection
          {userId}
          target={{
            kind: "conversation",
            projectManagementSlugId,
            conversationSlugId,
          }}
          disabled={busy || dirty || visit.dirty}
        />
      {/if}
    </div>
    {#if saved.isLocked}<p role="status">{m.participation_settings_locked()}</p
      >{/if}
  {:else if query.data === "unavailable"}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if !query.isError}
    <Skeleton class="h-20 w-full" />
  {/if}
  {#if message}<p role="status">{message}</p>{/if}
  {#snippet footer(cancel)}
    <Button variant="neutral" disabled={busy} onclick={cancel}
      >{m.project_create_cancel()}</Button
    >
    <Button variant="solid" disabled={!canStage} onclick={done}
      >{m.authoring_done()}</Button
    >
  {/snippet}
</EditorDialog>
