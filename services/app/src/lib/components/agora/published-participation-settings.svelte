<script lang="ts">
  import {
    createQuery,
    type CreateQueryResult,
    replaceEqualDeep,
  } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick } from "svelte";

  import { ApiRequestError } from "#lib/api/api-request-error.js";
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
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import Button from "$ui/shared/button.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import {
    preferenceChanges,
    publishedEmailIssue,
  } from "./conversation-preferences.js";
  import ConversationPreferences from "./conversation-preferences.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import EmailUpdateSettingsSection from "./email-update-settings-section.svelte";
  import LiveDeletionSection from "./live-deletion-section.svelte";
  import {
    activitySettingsParentHref,
    managementConversationTab,
  } from "./management-navigation.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import { organizationBackLink } from "./organization-navigation.js";
  import ParticipationModeField from "./participation-mode-field.svelte";
  import PreModerationField from "./pre-moderation-field.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectSectionNavigation from "./project-section-navigation.svelte";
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
  import SettingsLink from "./settings-link.svelte";
  import { createSettingsSectionScroller } from "./settings-section-scroller.js";

  let {
    setupQuery,
    userId,
    conversationSlugId,
    projectSlugId,
    showMappingResultPreference = false,
    resultsSettings,
  }: {
    setupQuery: CreateQueryResult;
    userId: string;
    conversationSlugId: string;
    projectSlugId?: string;
    showMappingResultPreference?: boolean;
    resultsSettings?: Snippet;
  } = $props();
  const session = getProjectManagementSession();
  const visit = getActivityPreviewVisit();
  const kept = getPublishedPreviewSettings();
  const opening = providePublishedSettingsOpening();
  const toolbar = getManagementToolbar();
  const id = $props.id();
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
      (!query.isError ||
        isTransientReadFailure(query.error) ||
        (query.error instanceof ApiRequestError &&
          query.error.failure.kind === "invalid-response"))
      ? query.data
      : undefined,
  );
  const hasPreModeration = $derived(!!saved?.preModeration);
  const sections = $derived([
    ...(toolbar.details
      ? [{ id: "details", label: m.conversation_settings_details() }]
      : []),
    { id: "access", label: m.project_detail_participation() },
    ...(hasPreModeration
      ? [{ id: "moderation", label: m.moderation_section() }]
      : []),
    { id: "survey", label: m.activity_survey_title() },
    { id: "analysis", label: m.draft_preview_analysis() },
    ...(projectSlugId
      ? [
          { id: "email-updates", label: m.email_update_section() },
          { id: "danger-zone", label: m.account_deletion_danger_zone() },
        ]
      : []),
  ]);
  let selectedSection = $state<string>();
  const activeSection = $derived(
    sections.find((section) => section.id === selectedSection)?.id ??
      sections[0].id,
  );
  const scroller = createSettingsSectionScroller({
    id,
    sections: () => sections,
    onActiveChange: (section: string) => {
      selectedSection = section;
    },
  });
  let discovery = $state.raw<HTMLElement | null>(null);
  // The participation read can finish after the dialog's initial focus, or
  // after a retry. Reveal the actual discovery switch once it is mounted.
  function focusVisibility(section: HTMLElement) {
    if (page.url.hash !== "#visibility") return;
    const frame = requestAnimationFrame(() => {
      if (!open || !discovery?.isConnected) return;
      if (!scroller.reveal({ section: "access", targetId: discovery.id }))
        section.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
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
  const choice = $derived(choiceChanged && edit ? edit.choice : saved?.choice);
  const emailIssue = $derived(
    saved && choice
      ? publishedEmailIssue({
          current: saved,
          choice,
          changes: edit?.preferences?.changes,
        })
      : undefined,
  );
  const canStage = $derived(
    saved &&
      !busy &&
      opening.canKeep &&
      (!edit || (!saved.isLocked && !emailIssue)),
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
    const fallback = activitySettingsParentHref({
      conversationSlugId,
      tab: managementConversationTab({
        section: page.params.section,
        url: page.url,
      }),
      search: page.url.search,
    });
    const replace = (href: string) =>
      goto(href, { replace: true, reset: false });
    const previous = organizationBackLink({
      origin: page.state.previousScreen,
      observedPush: true,
      replace,
    });
    try {
      if (
        previous &&
        new URL(previous.href).pathname === fallback.split("?")[0]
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
  variant="settings"
  dir={getTextDirection()}
  closeLabel={m.project_create_cancel()}
  onDiscardPublishedChanges={() => {
    visit.discard();
  }}
  onLocalClose={() => void close()}
>
  <ActivityReadFeedback
    {query}
    message={m.conversation_settings_load_error()}
  />
  {#if saved}
    <div
      class="
        flex h-full min-w-0 gap-4
        max-sm:flex-col max-sm:gap-3
      "
    >
      <ProjectSectionNavigation
        {id}
        {sections}
        active={activeSection}
        dir={getTextDirection()}
        label={m.conversation_settings_title()}
        onSelect={(section: string) => {
          scroller.reveal({ section });
        }}
      />
      <div
        class="
          flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto
          overscroll-contain pb-3
          sm:scroll-pt-7 sm:gap-7 sm:rounded-2xl sm:border sm:border-sky-lighter
          sm:bg-sky-white sm:p-7
          [&>section]:grid [&>section]:shrink-0 [&>section]:gap-4
          [&>section]:focus-visible:outline-primary-base
        "
        {@attach scroller.attach}
      >
        {#if toolbar.details}
          <section id={`${id}-details`} tabindex="-1">
            <h2 class="text-lg font-semibold"
              >{m.conversation_settings_details()}</h2
            >
            <ActivityReadFeedback
              query={setupQuery}
              message={m.conversation_settings_load_error()}
            />
            {@render toolbar.details()}
            <Disclosure label={m.management_link_and_slug()}>
              <SettingsLink
                label={m.management_activity_link()}
                href={participantConversationHref({ conversationSlugId })}
                slug={conversationSlugId}
              />
            </Disclosure>
          </section>
        {/if}
        <section id={`${id}-access`} tabindex="-1" {@attach focusVisibility}>
          <h2 class="text-lg font-semibold"
            >{m.project_detail_participation()}</h2
          >
          <ParticipationModeField
            dir={getTextDirection()}
            disabled={saved.isLocked || busy}
            projectDefault={saved.projectParticipationMode}
            value={choice && override(choice)}
            onchange={select}
          />
          <ConversationPreferences
            bind:discoveryRef={discovery}
            defaults={saved.defaults}
            {emailIssue}
            value={{ ...saved.preferences, ...edit?.preferences?.changes }}
            disabled={saved.isLocked || busy}
            onchange={changePreferences}
          />
        </section>
        {#if saved.preModeration}
          <section
            id={`${id}-moderation`}
            tabindex="-1"
            aria-labelledby={`${id}-moderation-heading`}
          >
            <h2 id={`${id}-moderation-heading`} class="text-lg font-semibold">
              {m.moderation_section()}
            </h2>
            <PreModerationField
              dir={getTextDirection()}
              value={edit?.preModeration
                ? edit.preModeration.override
                : saved.preModeration.override}
              projectDefault={saved.preModeration.projectDefault}
              disabled={saved.isLocked || busy}
              onchange={changeApproval}
            />
          </section>
        {/if}
        <section id={`${id}-survey`} tabindex="-1">
          <PublishedActivitySurvey {userId} {conversationSlugId} />
        </section>
        <section id={`${id}-analysis`} tabindex="-1">
          <h2 class="text-lg font-semibold">{m.draft_preview_analysis()}</h2>
          {@render toolbar.analysis?.()}
          {#if showMappingResultPreference}
            <PublishedMappingResultPreference {conversationSlugId} {userId} />
          {/if}
          {@render resultsSettings?.()}
        </section>
        {#if projectSlugId}
          <section id={`${id}-email-updates`} tabindex="-1">
            <EmailUpdateSettingsSection
              id={`${id}-email`}
              disabled={busy}
              scope={{ projectSlugId, conversationSlugId }}
            />
          </section>
          <section id={`${id}-danger-zone`} tabindex="-1">
            <LiveDeletionSection
              {userId}
              target={{
                kind: "conversation",
                projectSlugId,
                conversationSlugId,
              }}
              disabled={busy || dirty || visit.dirty}
            />
          </section>
        {/if}
      </div>
    </div>
    {#if saved.isLocked}<p role="status">{m.participation_settings_locked()}</p
      >{/if}
  {:else if query.data === "unavailable"}
    <p role="status">{m.participant_conversation_not_found()}</p>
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
