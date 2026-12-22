<script lang="ts">
  import { onDestroy, untrack } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { apiLanguageHeaders } from "#lib/api/create-api-client.js";
  import {
    postApiV1AbuseReportOutcome,
    postApiV1AbuseReportSubmit,
  } from "#lib/api/generated/sdk.gen.js";
  import {
    boundedBallotRequest,
    confirmWrite,
  } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { signInEntry } from "$ui/agora/sign-in-entry.js";
  import type { WorkspaceLoginTarget } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import Select from "$ui/shared/select.svelte";

  import {
    fieldChoices,
    type Reason,
    reasonChoices,
    reportLabels,
    reportScope,
    type ReportSelection,
    type Target,
  } from "./abuse-report.js";
  import { getProjectManagementList } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    target,
    owner,
    opener,
    displayedText,
    onclose,
    afterCheck,
    fallbackId,
    available = true,
  }: ReportSelection & {
    onclose: () => void;
    afterCheck?: WorkspaceLoginTarget["afterCheck"];
    fallbackId?: string;
    available?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  const auth = getProjectManagementList();
  const trigger = untrack(() => opener);
  const parentDialog = trigger.closest<HTMLElement>('[role="dialog"]');
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  const dir = $derived(getTextDirection());
  const scope = $derived(reportScope(target));
  const choices = $derived(fieldChoices(target));
  const creditReport = $derived(
    target.kind === "project" && target.field === "credit",
  );
  let field = $derived<
    Extract<Target, { kind: "organization" | "project" }>["field"] | undefined
  >(creditReport ? "credit" : undefined);
  let reason = $state<Reason>();
  let explanation = $state("");
  let busy = $state(false);
  let sent = $state(false);
  let message = $state("");
  let uncertain = $state<string>();
  const current = $derived(available && owner === session.userId);
  let open = $derived(current);
  function discardUnavailableReport() {
    if (!current) onclose();
  }
  $effect.pre(discardUnavailableReport);
  let login = false;
  const subject = $derived(
    choices.length
      ? choices.find((choice) => choice.target.field === field)?.target
      : target,
  );
  const valid = $derived(
    subject && reason && (reason !== "other" || explanation.trim()),
  );
  async function send() {
    const { client, userId } = session;
    if (
      !owner ||
      !client ||
      owner !== userId ||
      busy ||
      !subject ||
      !reason ||
      !valid
    )
      return;
    const reportSlugId = uncertain ?? crypto.randomUUID();
    const { signal } = controller;
    const body = {
      target: subject,
      reason,
      reportSlugId,
      explanation: explanation.trim() || undefined,
      displayedText: displayedText?.slice(0, 12000),
    };
    busy = true;
    message = "";
    try {
      sent = await confirmWrite({
        signal,
        write: uncertain
          ? undefined
          : () =>
              boundedBallotRequest({
                signal,
                request: (signal) =>
                  postApiV1AbuseReportSubmit({
                    client,
                    body,
                    signal,
                    headers: apiLanguageHeaders(getDisplayLocale()),
                    throwOnError: true,
                  }),
              }),
        read: async () => {
          if (session.userId !== owner) return false;
          const { data } = await boundedBallotRequest({
            signal,
            request: (signal) =>
              postApiV1AbuseReportOutcome({
                client,
                signal,
                body: { reportSlugId },
                cache: "no-store",
                throwOnError: true,
              }),
          });
          return data.status === "received";
        },
        onReadError: session.reportSessionError,
      });
      if (!sent) uncertain = reportSlugId;
    } catch (error) {
      if (signal.aborted || session.userId !== owner) return;
      session.reportSessionError(error);
      message =
        hasHttpStatus(error, 409) || hasHttpStatus(error, 404)
          ? m.abuse_changed()
          : m.authoring_action_failed();
    } finally {
      busy = false;
    }
  }
</script>

<Dialog
  internal
  bind:open
  title={reportLabels[target.kind]()}
  closeLabel={m.workspace_dialog_close()}
  {dir}
  closeDisabled={busy}
  contentProps={{
    onEscapeKeydown: (event: Event) => {
      if (busy) event.preventDefault();
    },
    onInteractOutside: (event: Event) => {
      if (busy) event.preventDefault();
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const focusOpener = trigger.isConnected
        ? trigger
        : (parentDialog?.querySelector<HTMLButtonElement>("button:enabled") ??
          (fallbackId ? document.getElementById(fallbackId) : undefined) ??
          trigger);
      focusOpener.focus({ preventScroll: focusOpener === trigger });
      if (controller.signal.aborted || !current) return;
      onclose();
      if (login)
        auth.login?.({ opener: focusOpener, returnTo: "current", afterCheck });
    },
  }}
>
  <div class="grid gap-4">
    {#if sent}<p role="status">{m.abuse_sent()}</p>
    {:else}
      {#if creditReport && displayedText}
        <p class="min-w-0 font-semibold wrap-anywhere">
          {#each displayedText.split("\n") as line, index (`${index}:${line}`)}
            <bdi class="block">{line}</bdi>
          {/each}
        </p>
      {/if}
      <p>{scope === "contribution" ? m.abuse_shared() : m.abuse_private()}</p>
      {#if scope === "activity"}
        <p class="text-sm text-ink-light">{m.abuse_activity_help()}</p>
      {:else if scope === "contribution"}
        <p class="text-sm text-ink-light">{m.abuse_facilitator_help()}</p>
      {/if}
      {#if !owner}
        <a class="underline" href="mailto:legal@zkorum.com">{m.abuse_email()}</a
        >
        {#if auth.login}<Button
            onclick={() => {
              login = true;
              open = false;
            }}>{signInEntry(session.isGuest).label}</Button
          >{/if}
      {:else}
        {#if choices.length}
          <Select
            type="single"
            {dir}
            items={choices.map((choice) => ({
              label: choice.label,
              value: choice.target.field,
            }))}
            bind:value={field}
            disabled={busy || !!uncertain}
            placeholder={m.abuse_what()}
            triggerProps={{ "aria-label": m.abuse_what() }}
          />
        {/if}
        <Select
          type="single"
          {dir}
          items={reasonChoices(target)}
          bind:value={reason}
          disabled={busy || !!uncertain}
          placeholder={m.abuse_reason()}
          triggerProps={{ "aria-label": m.abuse_reason() }}
        />
        <Field
          label={reason === "other"
            ? m.abuse_explanation()
            : m.abuse_optional()}
          multiline
          bind:value={explanation}
          readonly={busy || !!uncertain}
          textareaProps={{
            maxlength: 2000,
            required: reason === "other",
            dir: "auto",
          }}
        />
        {#if uncertain}<p role="status"
            >{m.participant_statement_report_unconfirmed()}</p
          >
        {:else if message}<p role="alert">{message}</p>{/if}
        <Button
          variant="solid"
          loading={busy}
          disabled={!valid}
          onclick={() => void send()}
        >
          {uncertain ? m.project_create_check_again() : m.abuse_send()}
        </Button>
      {/if}
    {/if}
  </div>
</Dialog>
