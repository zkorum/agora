<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onMount, untrack } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { projectManagementListKey } from "#lib/api/project-management-cache.js";
  import {
    confirmDeletion,
    type DeletionReview,
    deletionReviewOptions,
    type DeletionTarget,
    parsePendingDeletion,
    refreshAfterRemoval,
  } from "#lib/api/workspace-deletion.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import DeletionConfirmationBody from "$ui/agora/deletion-confirmation-body.svelte";
  import Button from "$ui/shared/button.svelte";
  import {
    type DialogHost,
    getDialogHistory,
  } from "$ui/shared/dialog-views.js";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import EditorDialog from "./editor-dialog.svelte";
  import {
    manageHref,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let { userId, host }: { userId: string; host: DialogHost | undefined } =
    $props();
  const dialogHistory = getDialogHistory();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const origin = untrack(() => page.url.href);
  const locale = untrack(getDisplayLocale);
  const storageKey = untrack(
    () => `agora.pending-deletion:${userId}:${page.url.pathname}`,
  );
  const cancelId = $props.id();
  let mounted = false;
  let visit = 0;
  let shown = $state(false);
  let target = $state.raw<DeletionTarget>();
  let review = $state.raw<DeletionReview>();
  let status = $state<
    | "reading"
    | "ready"
    | "saving"
    | "checking"
    | "unknown"
    | "failed"
    | "denied"
  >("reading");
  let changed = $state(false);
  let opener: Element | null;
  const busy = $derived(status === "saving" || status === "checking");
  const action = $derived(
    target?.kind === "project"
      ? m.project_delete_action()
      : target?.kind === "draft"
        ? m.participant_statement_draft_discard()
        : m.conversation_delete_action(),
  );
  const current = (generation: number) =>
    mounted &&
    session.userId === userId &&
    visit === generation &&
    page.url.href === origin;

  function remember(value?: DeletionTarget) {
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* The active dialog can still check in memory. */
    }
  }
  onMount(() => {
    mounted = true;
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const bookmark = parsePendingDeletion(saved);
        if (bookmark) {
          target = bookmark;
          shown = true;
          void read(true);
        } else remember();
      }
    } catch {
      remember();
    }
    return () => {
      mounted = false;
    };
  });
  export function open(value: DeletionTarget) {
    if (!mounted || shown || session.userId !== userId) return;
    opener = document.activeElement;
    target = value;
    changed = false;
    shown = true;
    void read(false);
  }
  function close() {
    if (busy) return;
    ++visit;
    shown = false;
    review = undefined;
    remember();
  }
  async function removed(value: DeletionTarget, generation: number) {
    remember();
    status = "ready";
    shown = false;
    const [dismissed] = await Promise.all([
      dialogHistory?.afterDismiss(),
      refreshAfterRemoval({ cache, userId, target: value }),
    ]);
    if (dismissed === false || !current(generation) || navigating.type !== null)
      return;
    if (value.kind !== "draft") {
      showSuccessToast({
        id: `${value.kind}-deleted`,
        message:
          value.kind === "project"
            ? m.project_deleted()
            : m.conversation_deleted(),
      });
    }
    await goto(
      value.kind === "project"
        ? manageHref()
        : managementProjectSlugHref(value.projectSlugId),
      { replace: true },
    );
  }
  async function read(checking: boolean) {
    const value = target;
    if (!value || !session.client) return;
    const generation = ++visit;
    status = checking ? "checking" : "reading";
    review = undefined;
    try {
      const options = deletionReviewOptions({
        client: session.client,
        userId,
        target: value,
        locale,
        checkingOutcome: checking,
        current: () => session.userId === userId,
        onSessionError: session.reportSessionError,
      });
      const result = await cache.query(options);
      if (!current(generation)) return;
      if (result === null) {
        remember();
        status = "denied";
        // Losing Delete alone need not revoke the overview or Settings.
        // Recheck their own authority rather than removing an allowed project.
        const relatedReads = {
          predicate: ({ queryKey }) =>
            queryKey[1] === userId &&
            !queryKey.includes("deletion") &&
            (queryKey[0] === projectManagementListKey ||
              queryKey.includes(value.projectSlugId) ||
              (value.kind === "conversation" &&
                queryKey.includes(value.conversationSlugId)) ||
              (value.kind === "draft" && queryKey.includes(value.draftSlugId))),
        } satisfies Parameters<typeof cache.invalidateQueries>[0];
        cache.removeQueries({ ...relatedReads, type: "inactive" });
        void cache.invalidateQueries(relatedReads);
        return;
      }
      if (result.kind === "removed" && checking) {
        await removed(value, generation);
        return;
      }
      remember();
      changed ||= checking;
      review = result;
      status = "ready";
    } catch (error) {
      if (!current(generation)) return;
      status = hasHttpStatus(error, 409)
        ? "denied"
        : checking
          ? "unknown"
          : "failed";
    }
  }
  async function confirm() {
    const client = session.client;
    const value = target;
    if (
      !client ||
      !value ||
      !shown ||
      status !== "ready" ||
      !review ||
      !("reviewToken" in review)
    )
      return;
    const generation = ++visit;
    status = "saving";
    remember(value);
    try {
      await confirmDeletion({
        client,
        locale,
        target: value,
        reviewToken: review.reviewToken,
      });
    } catch (error) {
      if (!current(generation)) return;
      session.reportSessionError(error);
      if (isUncertainWrite(error)) {
        await read(true);
      } else {
        remember();
        changed = true;
        await read(false);
      }
      return;
    }
    if (current(generation)) await removed(value, generation);
  }
</script>

{#if shown}
  <EditorDialog
    internal
    {host}
    open={shown}
    onLocalClose={close}
    dirty={false}
    {busy}
    dir={getTextDirection()}
    headingRole="confirmation"
    title={review && "title" in review
      ? m.conversation_delete_title({
          title: review.title || m.project_workspace_activity_untitled(),
        })
      : action}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onOpenAutoFocus(event: Event) {
        const cancel = document.getElementById(cancelId);
        if (cancel instanceof HTMLButtonElement && !cancel.disabled) {
          event.preventDefault();
          cancel.focus({ preventScroll: true });
        }
      },
      onCloseAutoFocus(event: Event) {
        if (opener instanceof HTMLElement && opener.isConnected) {
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }
      },
      escapeKeydownBehavior: busy ? "ignore" : "close",
      interactOutsideBehavior: busy ? "ignore" : "close",
    }}
  >
    <div role="status" aria-atomic="true">
      {#if status === "reading" || status === "checking"}
        <p>{m.selector_loading()}</p>
      {:else if review?.kind === "removed"}
        <p>{m.workspace_delete_already_removed()}</p>
      {:else if status === "denied"}
        <p>{m.workspace_delete_unavailable()}</p>
      {:else if status === "unknown"}
        <p>{m.workspace_delete_unconfirmed()}</p>
      {:else if review?.kind === "blocked"}
        <p>{m.project_delete_blocked()}</p>
      {:else if review}
        {@const item = review}
        {#if changed}<p>{m.workspace_delete_review_again()}</p>{/if}
        <DeletionConfirmationBody
          description={item.kind === "project"
            ? m.project_delete_description()
            : item.kind === "draft"
              ? m.conversation_delete_draft()
              : item.isClosed
                ? m.conversation_delete_closed()
                : m.conversation_delete_open()}
        >
          {#if item.kind === "project" && item.owners.length > 1}
            <p>
              {m.project_delete_shared_owners({
                owners: new Intl.ListFormat(getLocale()).format(item.owners),
              })}
            </p>
          {/if}
        </DeletionConfirmationBody>
      {/if}
    </div>
    {#if status === "failed"}
      <p role="alert">{m.project_create_workspace_error()}</p>
    {/if}
    {#snippet footer(cancel)}
      <Button
        id={cancelId}
        variant="neutral"
        size="control"
        disabled={busy}
        onclick={cancel}
      >
        {m.project_create_cancel()}
      </Button>
      {#if status === "unknown" || status === "failed"}
        <Button
          variant="neutral"
          size="control"
          onclick={() => void read(status === "unknown")}
          >{m.project_create_check_again()}</Button
        >
      {:else if review && "reviewToken" in review}
        <Button
          variant="danger"
          size="control"
          loading={status === "saving"}
          disabled={status !== "ready"}
          onclick={confirm}
        >
          {review.kind === "conversation"
            ? review.isClosed
              ? m.conversation_delete_confirm_closed()
              : m.conversation_delete_confirm_open()
            : action}
        </Button>
      {/if}
    {/snippet}
  </EditorDialog>
{/if}
