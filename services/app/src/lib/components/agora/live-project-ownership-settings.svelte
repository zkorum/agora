<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { refreshPublicProjectCredits } from "#lib/api/project-attributions.js";
  import {
    clearUnavailableProjectOwnership,
    projectManagementListKey,
  } from "#lib/api/project-management-cache.js";
  import { projectManagementOverviewKey } from "#lib/api/project-management-overview.js";
  import {
    changeProjectOwnership,
    checkProjectOwnershipCancellation,
    decideProjectOwnership,
    inviteProjectOwnerByEmail,
    ownershipOrganizationLabel,
    projectOwnershipKey,
    projectOwnershipOptions,
    visibleOwnershipData,
  } from "#lib/api/project-ownership.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { normalizeEmail } from "../../../../../shared/src/types/zod-email.js";
  import EditorDialog from "./editor-dialog.svelte";
  import OrganizationPicker from "./organization-picker.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectOwnershipInviteDialog from "./project-ownership-invite-dialog.svelte";
  import ProjectOwnershipLists from "./project-ownership-lists.svelte";

  let { projectSlugId }: { projectSlugId: string } = $props();
  interface Removal {
    action: "remove";
    targetSlugId: string;
  }
  interface Cancellation {
    action: "cancel";
    invitationSlugId: string;
  }
  type Dialog = { action: "offer" } | Removal | Cancellation;
  type Change =
    | {
        action: "add" | "invite" | "remove";
        senderSlugId: string;
        targetSlugId: string;
      }
    | { action: "email"; senderSlugId: string; email: string }
    | Cancellation;

  const session = getProjectManagementSession();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const active = (userId: string) => mounted && session.userId === userId;
  const cache = useQueryClient();
  const id = $props.id();
  const feedbackId = `${id}-feedback`;
  const ownership = createQuery(() =>
    projectOwnershipOptions({
      session,
      locale: getDisplayLocale(),
      projectSlugId,
    }),
  );
  const saved = $derived(
    visibleOwnershipData({ query: ownership, userId: session.userId }),
  );
  const senders = $derived(
    saved?.owners.filter((org) =>
      saved.senderSlugIds.includes(org.organizationSlugId),
    ) ?? [],
  );
  let dialog = $state.raw<Dialog>();
  let senderSlugId = $state<string>();
  let check = $state.raw<{ change: Change; userId: string }>();
  let working = $state(false);
  let status = $state("");
  let error = $state("");
  let trigger: HTMLElement | undefined;
  const sender = $derived(
    senders.find((org) => org.organizationSlugId === senderSlugId),
  );
  const invitation = $derived.by(() => {
    const staged = dialog;
    if (staged?.action === "cancel")
      return saved?.invitations.find(
        (item) => item.invitationSlugId === staged.invitationSlugId,
      );
  });
  const owner = $derived.by(() => {
    const staged = dialog;
    if (staged?.action === "remove" && saved && saved.owners.length > 1)
      return saved.owners.find(
        (org) => org.organizationSlugId === staged.targetSlugId,
      );
  });
  const decision = $derived.by((): Change | undefined => {
    if (dialog?.action === "cancel" && invitation) return dialog;
    if (dialog?.action === "remove" && owner && sender)
      return { ...dialog, senderSlugId: sender.organizationSlugId };
  });

  function open({
    next,
    opener,
  }: {
    next: Dialog;
    opener: HTMLElement | null;
  }) {
    if (working || check) return;
    trigger = opener ?? undefined;
    senderSlugId =
      senders.length === 1 ? senders[0].organizationSlugId : undefined;
    error = "";
    status = "";
    dialog = next;
  }

  function close() {
    if (working) return;
    dialog = undefined;
    if (!check) error = "";
  }

  function restoreFocus(event: Event) {
    event.preventDefault();
    if (!mounted) return;
    if (
      !status &&
      !error &&
      trigger?.isConnected &&
      !trigger.matches(":disabled")
    )
      trigger.focus({ preventScroll: true });
    else void focusFeedback();
    trigger = undefined;
  }

  async function focusFeedback() {
    // The outcome replaces the confirmation in the active list, which may
    // itself be in a dialog. Wait until that focus scope is active again.
    await tick();
    if (!mounted) return;
    const target =
      document.getElementById(feedbackId) ?? document.getElementById(id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }

  function refreshRelated({
    userId,
    restage = false,
  }: {
    userId: string;
    restage?: boolean;
  }) {
    if (restage) {
      // The write rejected this selection. Require fresh reads before another
      // confirmation, even when the subsequent refresh fails transiently.
      clearUnavailableProjectOwnership({
        cache,
        userId,
        unavailable: (slug) => slug === projectSlugId,
      });
    } else {
      void cache.invalidateQueries({
        queryKey: [projectOwnershipKey, userId, "project", projectSlugId],
      });
      void cache.invalidateQueries({
        queryKey: [projectOwnershipKey, userId, "search", projectSlugId],
      });
    }
    void cache.invalidateQueries({
      queryKey: [projectOwnershipKey, userId, "incoming"],
    });
    void cache.invalidateQueries({
      queryKey: [projectManagementListKey, userId],
    });
    void cache.invalidateQueries({
      queryKey: [projectManagementOverviewKey, userId, projectSlugId],
    });
  }

  async function finish({
    action,
    userId,
  }: {
    action: Change["action"];
    userId: string;
  }) {
    const closed = !dialog;
    status = {
      add: m.project_ownership_added,
      invite: m.project_ownership_invited,
      email: m.project_ownership_invited,
      remove: m.project_ownership_removed,
      cancel: m.project_ownership_cancelled,
    }[action]();
    error = "";
    dialog = undefined;
    check = undefined;
    refreshRelated({ userId });
    if (action === "add" || action === "remove")
      refreshPublicProjectCredits(cache);
    if (closed) await focusFeedback();
  }

  async function confirmed(change: Change) {
    const { client } = session;
    if (!client) return false;
    if (change.action === "cancel")
      return await checkProjectOwnershipCancellation({
        client,
        invitationSlugId: change.invitationSlugId,
      });
    const read = await ownership.refetch({ throwOnError: true });
    if (!read.isSuccess) return false;
    if (change.action === "invite" || change.action === "email") {
      return read.data.invitations.some(
        (invitation) =>
          invitation.sender.organizationSlugId === change.senderSlugId &&
          (change.action === "email"
            ? invitation.recipientKind === "email" &&
              normalizeEmail(invitation.recipientEmail) === change.email
            : invitation.recipientKind === "organization" &&
              invitation.recipient.organizationSlugId === change.targetSlugId),
      );
    }
    const owned = read.data.owners.some(
      (org) => org.organizationSlugId === change.targetSlugId,
    );
    return change.action === "add" ? owned : !owned;
  }

  async function checkOutcome() {
    const pending = check;
    if (!pending || !active(pending.userId) || working) return;
    const { userId, change } = pending;
    working = true;
    try {
      const success = await confirmed(change);
      if (!active(userId)) return;
      if (success) await finish({ action: change.action, userId });
      else error = m.project_ownership_unconfirmed();
    } catch (cause) {
      if (!active(userId)) return;
      session.reportSessionError(cause);
      error = m.project_ownership_unconfirmed();
    } finally {
      working = false;
    }
  }

  async function submit(change: Change) {
    const { client, userId } = session;
    if (
      !client ||
      !userId ||
      working ||
      check ||
      !active(userId) ||
      !senders.length
    )
      return;
    if (
      change.action !== "cancel" &&
      !saved?.senderSlugIds.includes(change.senderSlugId)
    )
      return;
    working = true;
    error = "";
    try {
      if (change.action === "cancel") {
        await decideProjectOwnership({
          client,
          body: {
            invitationSlugId: change.invitationSlugId,
            decision: "cancel",
          },
        });
      } else {
        const data =
          change.action === "email"
            ? await inviteProjectOwnerByEmail({
                client,
                body: {
                  projectSlugId,
                  senderSlugId: change.senderSlugId,
                  email: change.email,
                },
              })
            : await changeProjectOwnership({
                client,
                body: { projectSlugId, ...change },
              });
        if (!active(userId)) return;
        if (
          data.status === "already_owner" ||
          (data.status === "pending" &&
            (change.action === "add" || !data.invitationSlugId))
        ) {
          error =
            data.status === "already_owner"
              ? m.project_ownership_already_owner()
              : m.project_ownership_duplicate();
          dialog = undefined;
          refreshRelated({ userId, restage: true });
          return;
        }
      }
      if (active(userId)) await finish({ action: change.action, userId });
    } catch (cause) {
      if (!active(userId)) return;
      session.reportSessionError(cause);
      if (isUncertainWrite(cause)) {
        check = { change, userId };
      } else if (
        change.action === "email" &&
        hasHttpStatus(cause, [409, 422, 429])
      ) {
        error = hasHttpStatus(cause, 409)
          ? m.project_ownership_duplicate()
          : hasHttpStatus(cause, 429)
            ? m.org_invite_limit()
            : m.project_ownership_email_rejected();
      } else {
        const restage = hasHttpStatus(cause, [401, 403, 404, 409]);
        if (restage) dialog = undefined;
        refreshRelated({ userId, restage });
        error = m.project_ownership_action_failed();
      }
    } finally {
      working = false;
    }
    if (check) await checkOutcome();
  }
</script>

{#snippet feedback()}
  {#if status}<p id={feedbackId} tabindex="-1" role="status">{status}</p>{/if}
  {#if error}<p
      id={feedbackId}
      tabindex="-1"
      role="alert"
      class="text-red-darkest">{error}</p
    >{/if}
  {#if check}
    <Button
      variant="neutral"
      size="control"
      class="justify-self-start"
      loading={working}
      onclick={checkOutcome}>{m.org_check_again()}</Button
    >
  {/if}
{/snippet}

<section
  class="grid min-w-0 gap-3 border-t border-sky-lighter pt-6"
  aria-labelledby={id}
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 {id} data-project-ownership tabindex="-1" class="text-lg font-semibold"
      >{m.project_create_owner_heading()}</h2
    >
    {#if senders.length}
      <Button
        variant="neutral"
        size="control"
        class="max-w-full wrap-anywhere whitespace-normal"
        aria-haspopup="dialog"
        disabled={working || !!check}
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
          open({ next: { action: "offer" }, opener: event.currentTarget });
        }}
      >
        <Icon name="plus" size={16} />
        {m.project_ownership_invite_organization()}
      </Button>
    {/if}
  </div>
  {#if showReadRetry(ownership)}
    {#if !check || check.change.action === "cancel"}
      <ReadRetry
        message={m.project_create_options_error()}
        loading={ownership.isFetching}
        retry={() => void ownership.refetch()}
      />
    {/if}
  {:else if !saved}
    <p class="sr-only" role="status">{m.project_create_options_loading()}</p>
    <Skeleton class="h-14 w-full rounded-xl" />
  {/if}
  {#if saved}
    <p class="text-ink-light">{m.project_ownership_equal_rights()}</p>
    {#if senders.length}
      <ProjectOwnershipInviteDialog
        open={dialog?.action === "offer"}
        {projectSlugId}
        {saved}
        {senders}
        bind:senderSlugId
        {working}
        uncertain={!!check}
        {error}
        onedit={() => (error = "")}
        onsend={submit}
        oncheck={checkOutcome}
        onclose={close}
        {restoreFocus}
      />
    {/if}
    <ProjectOwnershipLists
      {projectSlugId}
      {saved}
      disabled={working || !!check}
      onrequest={open}
    >
      {#if !dialog || !senders.length}
        {@render feedback()}
      {:else if dialog.action !== "offer"}
        {@const removing = dialog.action === "remove"}
        <EditorDialog
          internal
          bind:open={
            () => dialog !== undefined,
            (open) => {
              if (!open) close();
            }
          }
          dirty={false}
          busy={working}
          headingRole="confirmation"
          title={removing
            ? m.project_ownership_remove()
            : m.project_ownership_cancel()}
          description={owner
            ? m.project_ownership_remove_warning({
                name: ownershipOrganizationLabel(owner),
              })
            : undefined}
          closeLabel={m.workspace_dialog_close()}
          dir={getTextDirection()}
          contentProps={{ onCloseAutoFocus: restoreFocus }}
        >
          <div class="grid gap-3 p-1 wrap-anywhere">
            {#if owner && (senders.length > 1 || !sender)}
              <OrganizationPicker
                organizations={senders}
                label={m.project_ownership_sending_organization()}
                placeholder={m.project_create_choose_organization()}
                bind:value={
                  () => senderSlugId ?? "",
                  (next: string) => (senderSlugId = next || undefined)
                }
                disabled={working || !!check}
                required
              />
            {:else if invitation}
              <p
                >{m.project_ownership_invitation_summary({
                  sender: ownershipOrganizationLabel(invitation.sender),
                  recipient:
                    invitation.recipientKind === "organization"
                      ? ownershipOrganizationLabel(invitation.recipient)
                      : invitation.recipientEmail,
                })}</p
              >
            {:else if !owner && !working && !error}
              <p role="status">{m.project_ownership_action_failed()}</p>
            {/if}
            {#if error}<p role="alert" class="text-red-darkest">{error}</p>{/if}
          </div>
          {#snippet footer()}
            <Button
              variant="neutral"
              size="control"
              disabled={working}
              onclick={close}
            >
              {m.project_create_cancel()}
            </Button>
            <Button
              variant="danger"
              size="control"
              loading={working}
              disabled={!working && !check && !decision}
              onclick={() => {
                if (check) void checkOutcome();
                else if (decision) void submit(decision);
              }}>{check ? m.org_check_again() : m.auth_confirm()}</Button
            >
          {/snippet}
        </EditorDialog>
      {/if}
    </ProjectOwnershipLists>
  {:else}
    {@render feedback()}
  {/if}
</section>
