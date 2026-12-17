<script module lang="ts">
  import type { ResultInputMode } from "$logic/agora/conversation-settings.js";

  export type QvAnalysisInputSelection = {
    closeId: number;
    selectionRevision: number;
    isSwitchable: boolean;
    servedInputMode: ResultInputMode;
  } & (
    | { status: "ready" }
    | { status: "pending" | "failed"; requestedInputMode: ResultInputMode }
  );
</script>

<script lang="ts">
  import { onDestroy } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { selectQvAnalysisInput } from "#lib/api/published-qv.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";

  import { getProjectManagementSession } from "./project-management-session.js";
  import ResultInputModeField from "./result-input-mode-field.svelte";

  let {
    conversationSlugId,
    selection,
    stale,
    readFresh,
    onchanged,
  }: {
    conversationSlugId: string;
    selection: QvAnalysisInputSelection;
    stale: boolean;
    readFresh: () => Promise<QvAnalysisInputSelection | undefined>;
    onchanged: () => void;
  } = $props();
  const session = getProjectManagementSession();
  type Attempt = Pick<
    QvAnalysisInputSelection,
    "closeId" | "selectionRevision"
  > & {
    inputMode: ResultInputMode;
  };
  let edit = $state.raw<Attempt>();
  let status = $state<"edit" | "saving" | "checking" | "unknown">("edit");
  let notice = $state<string>();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const selectedMode = $derived(
    selection.status === "ready"
      ? selection.servedInputMode
      : selection.requestedInputMode,
  );
  const busy = $derived(status === "saving" || status === "checking");
  const changed = $derived(
    !!edit && edit.selectionRevision !== selection.selectionRevision,
  );

  function choose(inputMode: ResultInputMode) {
    if (busy || status === "unknown") return;
    edit =
      inputMode === selectedMode
        ? undefined
        : {
            closeId: selection.closeId,
            selectionRevision: selection.selectionRevision,
            inputMode,
          };
    notice = undefined;
  }

  async function submit(checkOnly: boolean) {
    const { userId, client } = session;
    const attempt = edit;
    if (
      !userId ||
      !client ||
      !attempt ||
      !selection.isSwitchable ||
      (checkOnly ? status !== "unknown" : busy || changed || stale)
    )
      return;
    const target = conversationSlugId;
    const active = () =>
      mounted &&
      session.userId === userId &&
      conversationSlugId === target &&
      edit === attempt;
    status = checkOnly ? "checking" : "saving";
    notice = undefined;
    try {
      if (!checkOnly) {
        try {
          await selectQvAnalysisInput({
            client,
            body: { conversationSlugId: target, ...attempt },
          });
          if (!active()) return;
          onchanged();
        } catch (error) {
          if (!isUncertainWrite(error)) throw error;
          if (!active()) return;
        }
      }
      checkOnly = true;
      status = "checking";
      const current = await readFresh();
      if (!active()) return;
      if (!current) {
        status = "unknown";
        return;
      }
      status = "edit";
      edit = undefined;
      const acceptedMode =
        current.status === "ready"
          ? current.servedInputMode
          : current.requestedInputMode;
      if (
        current.closeId === attempt.closeId &&
        current.selectionRevision > attempt.selectionRevision &&
        acceptedMode === attempt.inputMode
      ) {
        onchanged();
        notice = m.result_inputs_saved();
      } else {
        notice = m.result_inputs_changed();
      }
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      status = checkOnly ? "unknown" : "edit";
      notice = checkOnly
        ? m.mapping_draft_unconfirmed()
        : hasHttpStatus(error, 409)
          ? m.result_inputs_changed()
          : m.authoring_action_failed();
      if (!checkOnly && hasHttpStatus(error, 409)) {
        try {
          await readFresh();
        } catch {
          /* Leave the conflict visible. */
        }
      }
    }
  }
</script>

<div class="grid gap-3 rounded-xl border border-sky-lighter p-4">
  <ResultInputModeField
    value={edit?.inputMode ?? selectedMode}
    switchCurrentResult
    dir={getTextDirection()}
    disabled={busy || status === "unknown" || stale}
    onchange={choose}
  />
  <div class="flex flex-wrap gap-2">
    {#if status === "unknown" || status === "checking"}
      <Button
        variant="neutral"
        loading={busy}
        onclick={() => void submit(true)}
      >
        {m.project_create_check_again()}
      </Button>
    {:else}
      {#if changed}
        <Button
          variant="neutral"
          onclick={() => {
            choose(selectedMode);
          }}
        >
          {m.mapping_draft_use_saved()}
        </Button>
      {/if}
      <Button
        variant="neutral"
        loading={busy}
        disabled={!edit || changed || stale}
        onclick={() => void submit(false)}>{m.result_inputs_save()}</Button
      >
    {/if}
  </div>
  {#if notice !== undefined || changed || status === "unknown"}
    <p role="status"
      >{notice ??
        (changed
          ? m.result_inputs_changed()
          : m.mapping_draft_unconfirmed())}</p
    >
  {/if}
</div>
