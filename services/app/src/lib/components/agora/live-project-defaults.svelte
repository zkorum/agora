<script lang="ts">
  import { onDestroy, tick } from "svelte";

  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import {
    isProjectSettingsConflict,
    isProjectSettingsUnavailable,
    projectDefaultsMatch,
    type ProjectManagementSettings,
    saveProjectDefaults,
    type SaveProjectDefaultsRequest,
  } from "#lib/api/project-management-settings.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import ParticipationModeField from "./participation-mode-field.svelte";
  import PreModerationField from "./pre-moderation-field.svelte";
  import ProjectConflictDialog from "./project-conflict-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    type ProjectChoices,
    type ProjectConflictReview,
    type ProjectDefaultsDraft,
    reviewProjectDefaults,
  } from "./project-settings-review.js";
  import TranslationLanguageFields from "./translation-language-fields.svelte";

  type Targets =
    SaveProjectDefaultsRequest["languageSettings"]["targetLanguageCodes"];
  interface Pending {
    request: SaveProjectDefaultsRequest;
    opening: ProjectManagementSettings;
  }
  type Issue =
    | { kind: "checking"; pending: Pending }
    | ProjectConflictReview
    | {
        kind: "failed" | "email_updates" | "changed";
      };
  let {
    saved,
    userId,
    dir,
    disabled,
    dirty = $bindable(),
    busy = $bindable(),
    readFresh,
    onUnavailable,
    onConfirmed,
  }: {
    saved: ProjectManagementSettings;
    userId: string;
    dir: "ltr" | "rtl";
    disabled: boolean;
    dirty: boolean;
    busy: boolean;
    readFresh: () => Promise<ProjectManagementSettings | undefined>;
    onUnavailable: () => void;
    onConfirmed: (params: {
      opening: ProjectManagementSettings;
      confirmed: ProjectManagementSettings;
      recovered: boolean;
    }) => Promise<void>;
  } = $props();
  const session = getProjectManagementSession();
  const id = $props.id();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  let draft = $state<ProjectDefaultsDraft>();
  let issue = $state.raw<Issue>();
  let notice = $state(false);
  const opening = $derived(draft?.opening ?? saved);
  const mode = $derived(draft?.participationMode ?? opening.participationMode);
  const approval = $derived(
    draft?.preModerationEnabled ?? opening.preModerationEnabled,
  );
  const language = $derived(
    draft?.languageSettings ?? opening.languageSettings,
  );
  const languageChanged = $derived(
    language.dynamicTranslationEnabled !==
      opening.languageSettings.dynamicTranslationEnabled ||
      language.targetLanguageCodes.length !==
        opening.languageSettings.targetLanguageCodes.length ||
      language.targetLanguageCodes.some(
        (code) => !opening.languageSettings.targetLanguageCodes.includes(code),
      ),
  );
  const blockedByEmail = $derived(
    saved.emailUpdatesEnabled &&
      mode !== opening.participationMode &&
      mode !== "email_verification",
  );
  const changed = $derived(
    languageChanged ||
      mode !== opening.participationMode ||
      approval !== opening.preModerationEnabled,
  );
  const canEdit = $derived(
    !disabled &&
      !busy &&
      issue?.kind !== "checking" &&
      issue?.kind !== "conflict",
  );
  $effect(() => {
    // Let the containing dialog guard navigation while this section has edits.
    dirty = changed || issue?.kind === "checking";
  });
  function edit() {
    if (!canEdit) return undefined;
    issue = undefined;
    notice = false;
    draft ??= {
      opening: $state.snapshot(saved),
      participationMode: saved.participationMode,
      preModerationEnabled: saved.preModerationEnabled,
      languageSettings: {
        ...saved.languageSettings,
        targetLanguageCodes: [...saved.languageSettings.targetLanguageCodes],
      },
    };
    return draft;
  }
  function active() {
    return mounted && session.userId === userId;
  }
  async function accept(params: Parameters<typeof onConfirmed>[0]) {
    await onConfirmed(params);
    if (!active()) return;
    draft = undefined;
    issue = undefined;
    notice = true;
  }
  function applyReview({
    current,
    choices,
  }: {
    current: ProjectManagementSettings;
    choices?: ProjectChoices;
  }) {
    if (!draft) return false;
    const result = reviewProjectDefaults({ draft, current, choices });
    if (result.kind === "conflict") {
      issue = result;
      return false;
    }
    issue = undefined;
    draft = result.draft;
    if (!changed) draft = undefined;
    return true;
  }
  async function resolve(choices?: ProjectChoices) {
    if (!active() || issue?.kind !== "conflict") return;
    if (choices) applyReview({ current: issue.current, choices });
    else issue = undefined;
    await tick();
    document
      .getElementById(changed && !blockedByEmail ? `${id}-save` : id)
      ?.focus();
  }
  async function reconcile(pending: Pending) {
    const confirmed = await readFresh();
    if (!active() || !confirmed) return;
    if (
      !projectDefaultsMatch({ settings: confirmed, request: pending.request })
    ) {
      if (!applyReview({ current: confirmed })) return;
      if (changed) {
        issue = {
          kind:
            confirmed.editToken === pending.request.editToken
              ? "failed"
              : "changed",
        };
        return;
      }
    }
    await accept({ opening: pending.opening, confirmed, recovered: true });
  }
  async function check() {
    if (busy || issue?.kind !== "checking") return;
    busy = true;
    try {
      await reconcile(issue.pending);
    } finally {
      busy = false;
    }
  }
  async function save() {
    const client = session.client;
    if (!client || !active() || !canEdit || !changed || blockedByEmail) return;
    issue = undefined;
    busy = true;
    let pending: Pending | undefined;
    try {
      const current = await readFresh();
      if (!active() || !current || !applyReview({ current })) return;
      if (!draft) {
        await accept({ opening: current, confirmed: current, recovered: true });
        return;
      }
      if (
        current.emailUpdatesEnabled &&
        draft.participationMode !== current.participationMode &&
        draft.participationMode !== "email_verification"
      )
        return;
      pending = {
        opening: current,
        request: {
          projectManagementSlugId: current.projectManagementSlugId,
          editToken: current.editToken,
          participationMode: draft.participationMode,
          preModerationEnabled:
            draft.preModerationEnabled !== current.preModerationEnabled
              ? draft.preModerationEnabled
              : undefined,
          languageSettings: $state.snapshot(draft.languageSettings),
        },
      };
      const result = await saveProjectDefaults({
        client,
        request: pending.request,
      });
      if (!active()) return;
      if (result.kind === "saved")
        await accept({
          opening: current,
          confirmed: result.settings,
          recovered: false,
        });
      else issue = { kind: result.reason };
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      if (isProjectSettingsUnavailable(error)) onUnavailable();
      else if (pending && isProjectSettingsConflict(error)) {
        issue = { kind: "changed" };
        await reconcile(pending);
      } else if (pending && isUncertainWrite(error)) {
        issue = { kind: "checking", pending };
        await reconcile(pending);
      } else {
        issue = { kind: "failed" };
      }
    } finally {
      busy = false;
    }
  }
</script>

<section
  data-project-defaults
  class="grid gap-4 border-t border-sky-lighter pt-6"
  aria-labelledby={id}
  aria-busy={busy}
>
  <h2 {id} tabindex="-1" class="text-lg font-semibold"
    >{m.project_defaults_heading()}</h2
  >
  <p class="text-ink-light">{m.project_defaults_description()}</p>
  <ParticipationModeField
    {dir}
    heading="h3"
    disabled={!canEdit}
    value={mode}
    onchange={(value: ProjectManagementSettings["participationMode"]) => {
      const editing = edit();
      if (editing) editing.participationMode = value;
    }}
  />
  <PreModerationField
    value={approval}
    disabled={!canEdit}
    onchange={(value: boolean | null) => {
      const editing = edit();
      if (editing && value !== null) editing.preModerationEnabled = value;
    }}
  />
  <TranslationLanguageFields
    {dir}
    disabled={!canEdit}
    bind:targetLanguageCodes={
      () => language.targetLanguageCodes,
      (targetLanguageCodes: Targets) => {
        const editing = edit();
        if (editing)
          editing.languageSettings.targetLanguageCodes = targetLanguageCodes;
      }
    }
    bind:dynamicTranslationEnabled={
      () => language.dynamicTranslationEnabled,
      (dynamicTranslationEnabled: boolean) => {
        const editing = edit();
        if (editing)
          editing.languageSettings.dynamicTranslationEnabled =
            dynamicTranslationEnabled;
      }
    }
  />
  {#if blockedByEmail || issue?.kind === "email_updates"}
    <p role="status">{m.project_defaults_email_guard()}</p>
  {/if}
  {#if issue?.kind === "checking"}
    <p role="status">{m.project_settings_save_unconfirmed()}</p>
    <Button type="button" variant="neutral" disabled={busy} onclick={check}
      >{m.project_create_check_again()}</Button
    >
  {:else if issue?.kind === "conflict"}
    <ProjectConflictDialog review={issue} onclose={resolve} />
  {:else if issue?.kind === "changed"}
    <p role="status">{m.project_settings_save_conflict()}</p>
  {:else if issue?.kind === "failed"}
    <p role="status">{m.project_workspace_settings_error()}</p>
  {:else if notice}
    <p role="status">{m.project_workspace_settings_saved()}</p>
  {/if}
  <div class="flex justify-end">
    <Button
      id={`${id}-save`}
      type="button"
      disabled={!canEdit || !changed || blockedByEmail}
      onclick={save}
      >{busy
        ? m.project_workspace_settings_saving()
        : m.project_defaults_save()}</Button
    >
  </div>
</section>
