<script lang="ts">
  import type { StatementActionResult } from "#lib/api/mapping-moderation.js";
  import * as m from "#lib/paraglide/messages.js";
  import LinkedStatementOrigin from "$ui/agora/linked-statement-origin.svelte";
  import Button from "$ui/shared/button.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Field from "$ui/shared/field.svelte";
  import Select from "$ui/shared/select.svelte";
  import type { SelectItem } from "$ui/shared/view-types.js";

  import { MAX_LENGTH_BODY } from "../../../../../shared/src/shared.js";
  import type { ModerationReason } from "../../../../../shared/src/types/zod.js";
  import EditorDialog from "./editor-dialog.svelte";
  import type { OpinionMove } from "./opinion-moderation.js";

  type Result = StatementActionResult | Promise<StatementActionResult>;
  type StatementAction =
    | { kind: "delete"; linked: boolean; onconfirm: (() => Result) | undefined }
    | {
        kind: "undo";
        description: string;
        onconfirm: (() => Result) | undefined;
      }
    | {
        kind: "moderate";
        description: string;
        reasons: readonly SelectItem<ModerationReason>[];
        onconfirm:
          | ((details: Pick<OpinionMove, "reason" | "explanation">) => Result)
          | undefined;
      };

  let {
    text,
    action,
    dir,
    onclose,
    returnFocus,
  }: {
    text: string;
    action: StatementAction;
    dir: "ltr" | "rtl";
    onclose: () => void;
    returnFocus: () => void;
  } = $props();
  const labels = {
    delete: {
      title: m.authoring_delete_statement,
      confirm: m.authoring_delete_statement,
    },
    undo: {
      title: m.moderation_undo_confirm_title,
      confirm: m.moderation_undo,
    },
    moderate: {
      title: m.moderation_moderate_statement,
      confirm: m.moderation_moderate,
    },
  };
  let open = $state(true);
  let saving = $state(false);
  let failed = $state(false);
  let recovery = $state.raw<Extract<StatementActionResult, object>>();
  let reason = $state<ModerationReason>();
  let explanation = $state("");

  async function confirm() {
    if (!open || saving || (!action.onconfirm && !recovery)) return;
    saving = true;
    failed = false;
    try {
      let saved: StatementActionResult;
      if (recovery) {
        saved = await recovery.check();
      } else if (action.kind === "moderate") {
        if (!reason || !action.onconfirm) return;
        saved = await action.onconfirm({
          reason,
          explanation: explanation.trim(),
        });
      } else {
        if (!action.onconfirm) return;
        saved = await action.onconfirm();
      }
      recovery = typeof saved === "object" ? saved : undefined;
      if (saved === true) open = false;
      else if (!recovery) failed = true;
    } catch {
      failed = true;
    } finally {
      saving = false;
    }
  }
</script>

<EditorDialog
  headingRole={action.kind === "moderate" ? undefined : "confirmation"}
  bind:open
  dirty={action.kind === "moderate" &&
    (reason !== undefined || explanation.trim() !== "")}
  dismissPolicy="close"
  busy={saving}
  {dir}
  title={labels[action.kind].title()}
  description={action.kind === "delete"
    ? m.authoring_delete_statement_confirm()
    : action.description}
  closeLabel={m.workspace_dialog_close()}
  rootProps={{
    onOpenChangeComplete: (next: boolean) => {
      if (!next) onclose();
    },
  }}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      returnFocus();
    },
  }}
>
  <div class="grid gap-4">
    {#if action.kind === "delete" && action.linked}<LinkedStatementOrigin
      />{/if}
    <blockquote
      class="rounded-lg bg-sky-white p-3 text-statement text-ink-base"
    >
      <ExpandableText {text} lines={4} />
    </blockquote>
    {#if action.kind === "moderate"}
      <Select
        type="single"
        {dir}
        variant="field"
        label={m.opinion_feed_reason()}
        placeholder={m.opinion_feed_reason()}
        items={action.reasons}
        value={reason}
        disabled={saving || !!recovery}
        onValueChange={(value: ModerationReason | undefined) => {
          reason = value;
        }}
      />
      <Field
        label={m.opinion_feed_explanation()}
        multiline
        readonly={saving || !!recovery}
        bind:value={explanation}
        textareaProps={{ maxlength: MAX_LENGTH_BODY }}
      />
    {/if}
    {#if failed}<p role="alert">{m.authoring_action_failed()}</p>{/if}
    {#if recovery}<p role="status">{m.org_handle_uncertain()}</p>{/if}
  </div>
  {#snippet footer(requestCancel)}
    <Button variant="neutral" disabled={saving} onclick={requestCancel}
      >{m.project_create_cancel()}</Button
    >
    <Button
      variant={action.kind === "delete" ? "danger" : "solid"}
      loading={saving}
      disabled={!recovery &&
        (!action.onconfirm || (action.kind === "moderate" && !reason))}
      onclick={confirm}
      >{recovery
        ? m.project_create_check_again()
        : labels[action.kind].confirm()}</Button
    >
  {/snippet}
</EditorDialog>
