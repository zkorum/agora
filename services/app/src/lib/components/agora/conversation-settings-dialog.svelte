<script lang="ts">
  import { replaceEqualDeep } from "@tanstack/svelte-query";
  import { type Snippet, tick, untrack } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { resolve } from "$app/paths";
  import {
    type ConversationEditorSettings,
    type ConversationSettings,
    defaultResultInputMode,
    type ResultInputMode,
  } from "$logic/agora/conversation-settings.js";
  import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
  import type { RankingConfig } from "$logic/agora/plural-voting.js";
  import {
    type PrioritizationMethod,
    prioritizationMethods,
  } from "$logic/agora/prioritization-method.js";
  import type { WorkspaceProject } from "$logic/agora/project-creation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { prioritizationMethodLabel } from "$ui/agora/prioritization-method.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import RequiredFieldsNote from "$ui/shared/required-fields-note.svelte";
  import Select from "$ui/shared/select.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import {
    countUnicodeCodePoints,
    MAX_LENGTH_CONVERSATION_BODY,
    MAX_LENGTH_CONVERSATION_TITLE,
  } from "../../../../../shared/src/shared.js";
  import ActivitySurveyFields from "./activity-survey-fields.svelte";
  import ConversationProjectFields from "./conversation-project-fields.svelte";
  import type { ConversationSettingsTarget } from "./conversation-settings.js";
  import EditorDialog from "./editor-dialog.svelte";
  import EmailUpdateSettingsSection from "./email-update-settings-section.svelte";
  import PluralVotingEditor from "./plural-voting-editor.svelte";
  import ProjectSurveyDialog from "./project-survey-dialog.svelte";
  import ResultInputModeField from "./result-input-mode-field.svelte";
  import { createSettingsSectionScroller } from "./settings-section-scroller.js";
  import type {
    DeletionDialogSubject,
    OpenEmailUpdates,
  } from "./view-types.js";
  import WorkspaceDeletion from "./workspace-deletion.svelte";

  let {
    settings: editorSettings,
    pending,
    status,
    switchCurrentResult,
    comparisonSubmissionsLocked,
    privateAmendmentSource,
    project,
    projectSources,
    linkedSourceId,
    target,
    dir,
    onclose,
    onapply,
    saveConfirmation,
    onEmailUpdates,
    deletion,
  }: {
    settings: ConversationEditorSettings;
    pending: boolean;
    status: "draft" | "open" | "closed";
    switchCurrentResult: boolean;
    comparisonSubmissionsLocked: boolean;
    privateAmendmentSource: boolean;
    project: WorkspaceProject;
    projectSources: readonly LinkedConversationSource[];
    linkedSourceId: string | undefined;
    target: ConversationSettingsTarget;
    dir: "ltr" | "rtl";
    onclose: (target: ConversationSettingsTarget) => void;
    onapply: (
      value: ConversationEditorSettings,
    ) => Promise<boolean | undefined>;
    onEmailUpdates?: OpenEmailUpdates;
    deletion?: Extract<DeletionDialogSubject, { kind: "conversation" }>;
    saveConfirmation: Snippet;
  } = $props();
  const id = $props.id();
  const created = $derived(status !== "draft");
  const openingSettings = untrack(() => editorSettings);
  let title = $state(openingSettings.title);
  let description = $state(openingSettings.description);
  let participation = $state(
    untrack(() => {
      const current = $state.snapshot(openingSettings.participation);
      return current.kind === "prioritizing" && comparisonSubmissionsLocked
        ? { ...current, allowParticipantStatements: false }
        : { ...current };
    }),
  );
  // The dialog owns these edits until Save; child controls must never mutate
  // an override (including its language list) in the confirmed record.
  let activitySettings = $state<ConversationSettings>(
    $state.snapshot(openingSettings.settings ?? {}),
  );
  const resultInputMode = $derived(defaultResultInputMode(activitySettings));
  const projectSurveyHref = $derived(
    `${localizeHref(resolve("/(agora)/project/[projectSlug]", { projectSlug: project.projectSlug }))}#project-survey`,
  );
  const session = untrack(() => target);
  const { opener, field } = session;
  let open = $state(true);
  let saveAttempted = $state(false);
  const nameMissing = $derived(!title.trim());
  const descriptionTooLong = $derived(
    countUnicodeCodePoints(description.trim()) > MAX_LENGTH_CONVERSATION_BODY,
  );
  const nameInvalid = $derived(saveAttempted && nameMissing);
  const descriptionInvalid = $derived(saveAttempted && descriptionTooLong);
  const sections = $derived([
    { id: "details", label: m.conversation_settings_details() },
    { id: "participation", label: m.project_detail_participation() },
    { id: "survey", label: m.activity_survey_section() },
    ...(participation.kind !== "gathering"
      ? ([{ id: "analysis", label: m.draft_preview_analysis() }] as const)
      : []),
    { id: "project", label: m.conversation_settings_defaults() },
    { id: "visibility", label: m.activity_visibility_settings() },
    ...(onEmailUpdates
      ? ([{ id: "email-updates", label: m.email_update_section() }] as const)
      : []),
    ...(deletion
      ? ([
          { id: "danger-zone", label: m.account_deletion_danger_zone() },
        ] as const)
      : []),
  ] as const);
  type Section = (typeof sections)[number]["id"];
  let active = $state<Section>("details");
  const scroller = createSettingsSectionScroller<Section>({
    id,
    sections: () => sections,
    onActiveChange: (section) => {
      active = section;
    },
  });
  const displayOptions = $derived([
    { value: "feed", label: m.draft_preview_feed() },
    { value: "deck", label: m.draft_preview_deck() },
  ] as const);
  const methodOptions = $derived(
    prioritizationMethods.map((value) => ({
      value,
      label: prioritizationMethodLabel(value),
    })),
  );
  const visibilityOptions = $derived([
    { value: "everyone", label: m.conversation_settings_everyone() },
    { value: "facilitators", label: m.conversation_settings_facilitators() },
  ] as const);
  const visibilityLocked = $derived(
    privateAmendmentSource &&
      participation.kind === "gathering" &&
      participation.gatheringMode === "amend",
  );
  const proposal = $derived({
    ...openingSettings,
    title,
    description,
    participation: $state.snapshot(
      visibilityLocked && participation.kind === "gathering"
        ? { ...participation, responseVisibility: "facilitators" as const }
        : participation,
    ),
    settings: $state.snapshot(activitySettings),
  } satisfies ConversationEditorSettings);
  // Compare the entire editable payload, preserving the existing equivalence
  // of defaults and the order-independent language selection.
  const comparable = $derived({
    ...proposal,
    settings: {
      ...proposal.settings,
      isIndexed: proposal.settings.isIndexed ?? true,
      aiLabelingEnabled: proposal.settings.aiLabelingEnabled ?? true,
      preferredOpinionGroupCount:
        proposal.settings.preferredOpinionGroupCount ?? null,
      defaultResultInputMode: resultInputMode,
      languageSettings: proposal.settings.languageSettings && {
        ...proposal.settings.languageSettings,
        targetLanguageCodes: [
          ...proposal.settings.languageSettings.targetLanguageCodes,
        ].sort(),
      },
    },
  });
  const initial = untrack(() => comparable);
  const dirty = $derived(replaceEqualDeep(initial, comparable) !== initial);
  const groupCountOptions = $derived([
    { value: "auto", label: m.project_create_auto() },
    ...[2, 3, 4, 5, 6].map((count) => ({
      value: String(count),
      label: String(count),
    })),
  ]);
  let visibilitySwitch = $state.raw<HTMLElement | null>(null);

  function focusField(event: Event) {
    if (field === "survey") {
      // The nested survey editor owns initial focus on the bookmarked question.
      event.preventDefault();
      return;
    }
    if (field === "email-updates") {
      if (scroller.reveal({ section: field })) event.preventDefault();
      return;
    }
    if (field === "visibility") {
      if (scroller.reveal({ section: field })) {
        event.preventDefault();
        visibilitySwitch?.focus({ preventScroll: true });
      }
      return;
    }
    const input = scroller.findTarget(`${id}-${field}`);
    if (input) {
      event.preventDefault();
      input.focus();
    }
  }
  function restoreFocus(event: Event) {
    if (opener?.isConnected) {
      event.preventDefault();
      opener.focus({ preventScroll: true });
    }
  }
  let failed = $state(false);
  let saving = $state(false);
  function validate() {
    failed = false;
    saveAttempted = true;
    return !nameMissing && !descriptionTooLong;
  }
  function focusInvalid() {
    scroller.reveal({
      section: "details",
      targetId: `${id}-${nameMissing ? "name" : "description"}`,
    });
  }
  async function saveSettings(): Promise<boolean | undefined> {
    if (!dirty) return true;
    if (saving) return undefined;
    if (editorSettings !== openingSettings) return false;
    saving = true;
    try {
      return await onapply(proposal);
    } finally {
      saving = false;
    }
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (pending) return;
    if (!validate()) {
      await tick();
      focusInvalid();
      return;
    }
    const saved = await saveSettings();
    if (saved) open = false;
    else failed = saved === false;
  }
  function shortcut(event: KeyboardEvent) {
    if (
      (event.metaKey || event.ctrlKey) &&
      event.key === "Enter" &&
      !event.isComposing &&
      (event.currentTarget instanceof HTMLInputElement ||
        event.currentTarget instanceof HTMLTextAreaElement)
    ) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }
</script>

{#snippet methodLabel(item: (typeof methodOptions)[number])}
  <span class="flex items-center gap-2"
    ><Icon name={item.value} />{item.label}</span
  >
{/snippet}

<EditorDialog
  {saveConfirmation}
  {dirty}
  saveOnExit={{
    validate,
    focusInvalid,
    save: saveSettings,
    description: m.activity_settings_leave_description(),
  }}
  busy={pending}
  bind:open
  {dir}
  variant="settings"
  title={m.conversation_settings_title()}
  description={m.conversation_settings_details()}
  closeLabel={m.workspace_dialog_close()}
  rootProps={{
    onOpenChangeComplete: (value: boolean) => {
      if (!value) onclose(session);
    },
  }}
  contentProps={{
    class: saving ? "data-nested-open:invisible" : undefined,
    onOpenAutoFocus: focusField,
    onCloseAutoFocus: restoreFocus,
  }}
>
  <form
    class="
      grid h-full grid-cols-[minmax(8rem,10rem)_minmax(0,1fr)] gap-4
      max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[auto_minmax(0,1fr)]
      max-md:gap-2
    "
    {id}
    novalidate
    onsubmit={save}
  >
    <nav
      class="
        flex flex-col items-stretch gap-0.5
        max-md:flex-row max-md:overflow-x-auto
      "
      aria-label={m.conversation_settings_title()}
    >
      {#each sections as item (item.id)}
        <Button
          variant="unstyled"
          class="
            cursor-pointer rounded-lg px-4 py-3 text-start
            aria-[current=location]:bg-sky-lighter
            max-md:flex-none max-md:p-2
          "
          aria-current={active === item.id ? "location" : undefined}
          aria-controls={`${id}-${item.id}`}
          onclick={() => {
            scroller.reveal({ section: item.id });
          }}>{item.label}</Button
        >
      {/each}
    </nav>
    <div
      class="
        min-h-0 scroll-pt-2 overflow-auto overscroll-contain rounded-xl border
        border-sky-lighter bg-sky-white px-[clamp(14px,3vw,28px)]
      "
      {@attach scroller.attach}
    >
      <section
        class="
          grid gap-4 border-sky-lighter py-6
          not-first:border-t
        "
        id={`${id}-details`}
        tabindex="-1"
      >
        <h2 class="text-lg font-semibold">
          {m.conversation_settings_details()}
        </h2>
        <RequiredFieldsNote />
        <Field
          label={m.conversation_settings_name()}
          readonly={pending}
          bind:value={title}
          error={nameInvalid
            ? m.conversation_settings_name_required()
            : undefined}
          inputProps={{
            id: `${id}-name`,
            onkeydown: shortcut,
            required: true,
            maxlength: MAX_LENGTH_CONVERSATION_TITLE,
          }}
        />
        <Field
          label={m.conversation_settings_description()}
          multiline
          readonly={pending}
          bind:value={description}
          error={descriptionInvalid
            ? m.conversation_settings_description_too_long({
                limit: formatExactAmount(MAX_LENGTH_CONVERSATION_BODY),
              })
            : undefined}
          textareaProps={{
            id: `${id}-description`,
            onkeydown: shortcut,
          }}
        />
      </section>
      <section
        class="
          grid gap-4 border-sky-lighter py-6
          not-first:border-t
        "
        id={`${id}-participation`}
        tabindex="-1"
      >
        <h2 class="text-lg font-semibold">
          {m.project_detail_participation()}
        </h2>
        {#if participation.kind === "polis"}
          <SettingRow
            title={m.conversation_settings_allow_opinions()}
            description={m.conversation_settings_participant_submissions_help()}
            icon="message"
            bind:checked={participation.allowNewOpinions}
            disabled={pending}
          />
          <Select
            type="single"
            variant="field"
            {dir}
            items={displayOptions}
            disabled={pending}
            label={m.draft_preview_display()}
            placeholder={m.draft_preview_display()}
            value={participation.display}
            onValueChange={(value: "feed" | "deck" | undefined) => {
              if (value) participation.display = value;
            }}
          />
        {:else if participation.kind === "prioritizing"}
          <Select
            type="single"
            variant="field"
            {dir}
            items={methodOptions}
            disabled={pending || created}
            label={m.draft_preview_method()}
            placeholder={m.draft_preview_method()}
            value={participation.method}
            triggerLabel={methodLabel}
            itemLabel={methodLabel}
            onValueChange={(value: PrioritizationMethod | undefined) => {
              participation.method = value;
              if (value !== "qv") delete participation.rankingConfig;
            }}
          />
          {#if participation.method === "qv"}
            <SettingRow
              title={m.authoring_opposition()}
              description={m.authoring_qv_help()}
              icon="qv"
              bind:checked={participation.allowOpposition}
              disabled={pending || created}
            />
            <PluralVotingEditor
              heading="h3"
              config={participation.rankingConfig}
              {projectSources}
              projectSurvey={project.survey}
              activitySurvey={activitySettings.activitySurvey}
              {linkedSourceId}
              disabled={pending}
              {dir}
              onchange={(rankingConfig: RankingConfig) => {
                participation.rankingConfig = rankingConfig;
                return true;
              }}
            />
          {:else if participation.method}
            <SettingRow
              title={m.conversation_settings_allow_opinions()}
              description={m.conversation_settings_participant_submissions_help()}
              icon="plus"
              bind:checked={participation.allowParticipantStatements}
              disabled={pending || comparisonSubmissionsLocked}
            />
          {/if}
        {:else if participation.gatheringMode === "amend" && !editorSettings.linkedConversation}<p>
            {m.gather_amend_empty()}
          </p>
        {:else}
          <SettingRow
            title={m.conversation_settings_allow_responses()}
            description={m.conversation_settings_participant_submissions_help()}
            icon="message"
            bind:checked={participation.allowNewResponses}
            disabled={pending}
          />
          <Select
            type="single"
            variant="field"
            {dir}
            items={visibilityOptions}
            disabled={pending || created || visibilityLocked}
            label={m.conversation_settings_visibility()}
            placeholder={m.conversation_settings_visibility()}
            value={visibilityLocked
              ? "facilitators"
              : participation.responseVisibility}
            onValueChange={(value: "everyone" | "facilitators" | undefined) => {
              if (value) participation.responseVisibility = value;
            }}
          />
        {/if}
      </section>
      <section
        class="grid gap-4 border-t border-sky-lighter py-6"
        id={`${id}-survey`}
        tabindex="-1"
      >
        <h2 class="text-lg font-semibold">{m.activity_survey_section()}</h2>
        <section
          class="grid min-w-0 gap-2"
          aria-labelledby={`${id}-project-survey`}
        >
          <h3 id={`${id}-project-survey`} class="font-semibold"
            >{m.project_survey_heading()}</h3
          >
          <ProjectSurveyDialog
            editor={{
              action: "link",
              scope: "project",
              survey: project.survey,
              href: projectSurveyHref,
            }}
            disabled={pending}
            {dir}
          />
        </section>
        <ActivitySurveyFields
          initialQuestion={target.field === "survey" ? target.pin : undefined}
          survey={activitySettings.activitySurvey}
          confirmedSurvey={editorSettings.settings?.activitySurvey}
          closed={status === "closed"}
          {dir}
          {pending}
          onapply={(survey: ProjectSurvey | undefined) => {
            activitySettings.activitySurvey = survey;
          }}
        />
      </section>
      {#if participation.kind !== "gathering"}
        <section
          class="grid gap-4 border-t border-sky-lighter py-6"
          id={`${id}-analysis`}
          tabindex="-1"
        >
          <h2 class="text-lg font-semibold">{m.draft_preview_analysis()}</h2>
          <ResultInputModeField
            value={resultInputMode}
            {switchCurrentResult}
            {dir}
            disabled={pending}
            onchange={(value: ResultInputMode) => {
              activitySettings.defaultResultInputMode = value;
            }}
          />
          {#if participation.kind === "polis"}
            <SettingRow
              title={m.conversation_settings_ai_labels()}
              description={m.conversation_settings_ai_labels_help()}
              icon="sparkles"
              disabled={pending}
              bind:checked={
                () => activitySettings.aiLabelingEnabled ?? true,
                (value: boolean) => {
                  activitySettings.aiLabelingEnabled = value;
                }
              }
            />
            <Select
              type="single"
              variant="field"
              {dir}
              disabled={pending}
              items={groupCountOptions}
              label={m.conversation_settings_preferred_groups()}
              placeholder={m.project_create_auto()}
              value={String(
                activitySettings.preferredOpinionGroupCount ?? "auto",
              )}
              onValueChange={(value: string | undefined) => {
                if (value)
                  activitySettings.preferredOpinionGroupCount =
                    value === "auto" ? null : Number(value);
              }}
            />
          {/if}
        </section>
      {/if}
      <section
        class="
          grid gap-4 border-sky-lighter py-6
          not-first:border-t
        "
        id={`${id}-project`}
        tabindex="-1"
      >
        <h2 class="text-lg font-semibold">
          {m.conversation_settings_defaults()}
        </h2>
        <ConversationProjectFields
          bind:settings={activitySettings}
          {dir}
          {project}
          disabled={pending}
        />
      </section>
      <section
        class="grid gap-4 border-t border-sky-lighter py-6"
        id={`${id}-visibility`}
        tabindex="-1"
      >
        <h2 class="text-lg font-semibold">{m.activity_visibility_settings()}</h2
        >
        <SettingRow
          title={m.conversation_settings_listed()}
          description={m.conversation_settings_listed_help()}
          icon="globe"
          bind:ref={visibilitySwitch}
          disabled={pending}
          switchProps={{
            "aria-describedby":
              project.directoryVisibility === "unlisted"
                ? `${id}-unlisted`
                : undefined,
          }}
          bind:checked={
            () => activitySettings.isIndexed ?? true,
            (value: boolean) => {
              activitySettings.isIndexed = value;
            }
          }
        />
        {#if project.directoryVisibility === "unlisted"}
          <p id={`${id}-unlisted`} class="text-sm text-ink-light"
            >{m.conversation_settings_unlisted_project()}</p
          >
        {/if}
      </section>
      {#if onEmailUpdates}
        <EmailUpdateSettingsSection
          id={`${id}-email-updates`}
          disabled={pending}
          onopen={onEmailUpdates}
        />
      {/if}
      {#if deletion}
        <div class="py-6">
          <WorkspaceDeletion
            target={deletion}
            {dir}
            sectionId={`${id}-danger-zone`}
            disabled={saving || pending}
          />
        </div>
      {/if}
    </div>
  </form>
  {#snippet footer(requestClose)}
    {#if failed}<p role="alert">{m.authoring_action_failed()}</p>{/if}

    <Button
      variant="neutral"
      size="control"
      disabled={pending}
      onclick={requestClose}>{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      size="control"
      type="submit"
      form={id}
      disabled={pending}>{m.conversation_settings_save_activity()}</Button
    >
  {/snippet}
</EditorDialog>
