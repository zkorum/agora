<script lang="ts">
  import {
    type CreateQueryResult,
    replaceEqualDeep,
  } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick, untrack } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    type DraftSettingsEdit,
    type DraftSettingsSnapshot as Draft,
    getDraftSettingsEdits,
  } from "$state/agora/draft-settings.js";
  import Button from "$ui/shared/button.svelte";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import {
    activitySurveyFromConfig,
    activitySurveyToConfig,
    type ChoiceDisplays,
    matchesSurveyConfig,
  } from "./activity-survey-config.js";
  import ActivitySurveyFields from "./activity-survey-fields.svelte";
  import {
    missingContact,
    preferenceChanges,
  } from "./conversation-preferences.js";
  import ConversationPreferences from "./conversation-preferences.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import LiveDeletionSection from "./live-deletion-section.svelte";
  import { managementDraftHref } from "./management-navigation.js";
  import { organizationBackLink } from "./organization-navigation.js";
  import ParticipationModeField from "./participation-mode-field.svelte";
  import PreModerationField from "./pre-moderation-field.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    settingsKey: key,
    result,
    query,
    pending,
    additional,
    additionalInvalid = false,
    additionalEdited = false,
    additionalBusy = false,
    onstageAdditional,
    setupDirty = false,
    showApproval = true,
  }: {
    settingsKey: string;
    result: Draft;
    query: CreateQueryResult;
    pending: boolean;
    additional?: Snippet<[boolean]>;
    additionalInvalid?: boolean;
    additionalEdited?: boolean;
    additionalBusy?: boolean;
    onstageAdditional?: () => (() => void) | undefined;
    setupDirty?: boolean;
    showApproval?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  const edits = getDraftSettingsEdits();
  const moderationHeading = $props.id();
  // Cancel discards only this visit. Save draft reviews staged fields against
  // their original baseline, not a later background read.
  const opening = untrack(() => ({
    key,
    userId: session.userId,
    draftSlugId: result.draft.draftSlugId,
    edit: edits.get(key),
  }));
  let edit = $state.raw(opening.edit);
  const baseline = $derived(edit?.baseline ?? result);
  const dirty = $derived(replaceEqualDeep(opening.edit, edit) !== opening.edit);
  let open = $state(true);
  let notice = $state<string>();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const dir = $derived(getTextDirection());
  const locked = $derived(additionalBusy || !isActive());
  const stale = $derived(pending || query.isFetching || query.isError);
  const contactRequired = $derived(
    missingContact({ changes: edit?.preferences, defaults: result.defaults }),
  );
  const doneDisabled = $derived(
    locked || stale || contactRequired || additionalInvalid,
  );
  const mappedSurvey = $derived(
    activitySurveyFromConfig({
      source: edit?.survey
        ? edit.survey.submitted
        : baseline.settings.surveyConfig,
    }),
  );
  const participationChoice = $derived(
    edit?.participation ?? baseline.settings.participation,
  );

  function isActive() {
    return (
      mounted &&
      !!session.userId &&
      session.userId === opening.userId &&
      key === opening.key &&
      result.draft.draftSlugId === opening.draftSlugId
    );
  }

  function update(change: Partial<Omit<DraftSettingsEdit, "baseline">>) {
    if (!open || locked) return;
    const {
      participation,
      preferences = {},
      approval,
      survey,
    } = {
      ...edit,
      ...change,
    };
    edit =
      participation ||
      Object.keys(preferences).length > 0 ||
      approval !== undefined ||
      survey
        ? { baseline, participation, preferences, approval, survey }
        : undefined;
    notice = undefined;
  }

  function applySurvey(
    value: ProjectSurvey | undefined,
    displays: ChoiceDisplays,
  ) {
    const submitted = activitySurveyToConfig({
      survey: value,
      displays,
      originals: mappedSurvey.originals,
    });
    update({
      survey: matchesSurveyConfig({
        submitted,
        read: baseline.settings.surveyConfig,
      })
        ? undefined
        : { submitted },
    });
  }

  function stage(next: DraftSettingsEdit | undefined) {
    if (next) edits.set(key, next);
    else edits.delete(key);
  }

  async function close(intent: "cancel" | "done") {
    if (!isActive()) return;
    let undoAdditional: (() => void) | undefined;
    try {
      if (intent === "done") {
        if (!open || doneDisabled) return;
        if (dirty) stage(edit);
        undoAdditional = onstageAdditional?.();
        open = false;
      }
      await tick();
      if (!isActive()) return;
      const href = managementDraftHref(opening.draftSlugId);
      const replace = (target: string) =>
        goto(target, { replace: true, reset: false });
      const previous = organizationBackLink({
        origin: page.state.previousScreen,
        observedPush: true,
        replace,
      });
      if (previous?.href === new URL(href, location.origin).href)
        await previous.follow();
      else await replace(href);
    } catch {
      if (!isActive()) return;
      // Keep the form editable and leave Cancel's original target intact.
      undoAdditional?.();
      if (intent === "done" && dirty && edits.get(key) === edit)
        stage(opening.edit);
      open = true;
      notice = m.authoring_action_failed();
    }
  }
</script>

<EditorDialog
  bind:open
  dirty={dirty || additionalEdited}
  variant="settings"
  busy={additionalBusy}
  {dir}
  title={m.conversation_settings_title()}
  closeLabel={m.workspace_dialog_close()}
  onLocalClose={() => void close("cancel")}
  {footer}
>
  <div class="grid gap-4">
    <ActivityReadFeedback
      {query}
      message={m.conversation_settings_load_error()}
    />
    <ParticipationModeField
      {dir}
      disabled={locked}
      projectDefault={result.projectParticipationMode}
      value={participationChoice.participationModeSettingsSource ===
      "conversation_override"
        ? participationChoice.participationMode
        : undefined}
      onchange={(value: Draft["projectParticipationMode"] | undefined) => {
        const participation: DraftSettingsEdit["participation"] =
          value === undefined
            ? { participationModeSettingsSource: "project_inherited" }
            : {
                participationModeSettingsSource: "conversation_override",
                participationMode: value,
              };
        const original = baseline.settings.participation;
        update({
          participation:
            replaceEqualDeep(original, participation) === original
              ? undefined
              : participation,
        });
      }}
    />
    <ConversationPreferences
      defaults={result.defaults}
      disabled={locked}
      value={{ ...baseline.settings, ...edit?.preferences }}
      onchange={(change: DraftSettingsEdit["preferences"]) => {
        update({
          preferences: preferenceChanges({
            expected: baseline.settings,
            changes: { ...edit?.preferences, ...change },
          }),
        });
      }}
    />
    {#if showApproval && baseline.settings.preModerationEnabledOverride !== undefined}
      <section class="grid min-w-0 gap-2" aria-labelledby={moderationHeading}>
        <h3 id={moderationHeading} class="font-semibold">
          {m.moderation_section()}
        </h3>
        <PreModerationField
          {dir}
          disabled={locked}
          value={edit?.approval === undefined
            ? baseline.settings.preModerationEnabledOverride
            : edit.approval}
          onchange={(value: boolean | null) => {
            update({
              approval:
                value === baseline.settings.preModerationEnabledOverride
                  ? undefined
                  : value,
            });
          }}
        />
      </section>
    {/if}
    {@render additional?.(locked)}
    <ActivitySurveyFields
      activitySaveLabel={m.participant_statement_draft_save()}
      survey={mappedSurvey.survey}
      confirmedSurvey={activitySurveyFromConfig({
        source: baseline.settings.surveyConfig,
      }).survey}
      displays={mappedSurvey.displays}
      pending={stale || locked}
      {dir}
      closed={false}
      onapply={applySurvey}
    />
    {#if isActive() && session.userId}
      <LiveDeletionSection
        userId={session.userId}
        target={{
          kind: "draft",
          projectSlugId: result.draft.projectSlugId,
          draftSlugId: result.draft.draftSlugId,
        }}
        disabled={stale ||
          locked ||
          !!edit ||
          dirty ||
          additionalEdited ||
          additionalInvalid ||
          setupDirty}
      />
    {/if}
    {#if notice}<p role="status">{notice}</p>{/if}
  </div>
</EditorDialog>

{#snippet footer(cancel: () => void)}
  <Button variant="neutral" disabled={additionalBusy} onclick={cancel}
    >{m.project_create_cancel()}</Button
  >
  <Button
    variant="solid"
    disabled={doneDisabled}
    onclick={() => void close("done")}>{m.authoring_done()}</Button
  >
{/snippet}
