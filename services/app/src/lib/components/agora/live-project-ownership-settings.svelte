<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableProjectOwnership,
    projectManagementListKey,
  } from "#lib/api/project-management-cache.js";
  import { projectManagementOverviewKey } from "#lib/api/project-management-overview.js";
  import {
    changeProjectOwnership,
    checkProjectOwnershipCancellation,
    decideProjectOwnership,
    ownershipOrganizationLabel,
    projectOwnershipKey,
    projectOwnershipOptions,
    type ProjectOwnershipState,
    searchProjectOwnershipOptions,
    visibleOwnershipData,
  } from "#lib/api/project-ownership.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import Select from "$ui/shared/select.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import OrganizationInvitationDates from "./organization-invitation-dates.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let { projectManagementSlugId }: { projectManagementSlugId: string } =
    $props();
  type Ownership = ProjectOwnershipState;
  type Organization = Ownership["owners"][number];
  type Change =
    | {
        action: "add" | "invite" | "remove";
        targetSlugId: string;
      }
    | {
        action: "cancel";
        invitationSlugId: string;
      };
  interface Check {
    change: Change;
    senderSlugId: string | undefined;
  }

  const session = getProjectManagementSession();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const active = (userId: string) => mounted && session.userId === userId;
  const cache = useQueryClient();
  const id = $props.id();
  const labels = {
    add: m.project_ownership_add,
    invite: m.project_ownership_invite,
    remove: m.project_ownership_remove,
    cancel: m.project_ownership_cancel,
  };
  const ownership = createQuery(() =>
    projectOwnershipOptions({
      session,
      locale: getDisplayLocale(),
      projectManagementSlugId,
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
  const searchSender = $derived(senders.at(0)?.organizationSlugId);
  let search = $state("");
  const searchText = $derived(search.trim());
  const results = createQuery(() =>
    searchProjectOwnershipOptions({
      session,
      locale: getDisplayLocale(),
      projectManagementSlugId,
      senderSlugId: searchSender,
      query: searchText,
    }),
  );
  const matches = $derived(
    visibleOwnershipData({ query: results, userId: session.userId }),
  );

  let change = $state.raw<Change>();
  let senderSlugId = $state<string>();
  let check = $state.raw<Check>();
  let submitting = $state(false);
  let checking = $state(false);
  const working = $derived(submitting || checking);
  let status = $state("");
  let error = $state("");
  let trigger: HTMLElement | undefined;
  let searchInput = $state.raw<HTMLInputElement | null>(null);
  const sender = $derived(
    senders.find((org) => org.organizationSlugId === senderSlugId),
  );
  const invitation = $derived.by(() => {
    const staged = change;
    if (staged?.action === "cancel")
      return saved?.invitations.find(
        (item) => item.invitationSlugId === staged.invitationSlugId,
      );
  });
  const target = $derived.by(() => {
    const staged = change;
    if (!saved || !senders.length || !staged) return;
    if (staged.action === "cancel") return invitation?.recipient;
    const owner = saved.owners.find(
      (org) => org.organizationSlugId === staged.targetSlugId,
    );
    if (staged.action === "remove")
      return saved.owners.length > 1 ? owner : undefined;
    if (
      owner ||
      saved.invitations.some(
        (item) => item.recipient.organizationSlugId === staged.targetSlugId,
      )
    )
      return;
    return matches?.find(
      (org) =>
        org.organizationSlugId === staged.targetSlugId &&
        org.action === staged.action,
    );
  });

  function confirm(next: Change, event: MouseEvent) {
    if (working || check) return;
    trigger =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : undefined;
    senderSlugId =
      senders.length === 1 ? senders[0].organizationSlugId : undefined;
    error = "";
    status = "";
    change = next;
  }

  function close() {
    if (working) return;
    change = undefined;
  }

  function restoreFocus(event: Event) {
    event.preventDefault();
    if (!mounted) return;
    const heading = document.getElementById(id);
    if (status) heading?.focus();
    else if (trigger?.isConnected && !trigger.matches(":disabled"))
      trigger.focus();
    else (searchInput ?? heading)?.focus();
    trigger = undefined;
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
        unavailable: (slug) => slug === projectManagementSlugId,
      });
    } else {
      void cache.invalidateQueries({
        queryKey: [
          projectOwnershipKey,
          userId,
          "project",
          projectManagementSlugId,
        ],
      });
      void cache.invalidateQueries({
        queryKey: [
          projectOwnershipKey,
          userId,
          "search",
          projectManagementSlugId,
        ],
      });
    }
    void cache.invalidateQueries({
      queryKey: [projectOwnershipKey, userId, "incoming"],
    });
    void cache.invalidateQueries({
      queryKey: [projectManagementListKey, userId],
    });
    void cache.invalidateQueries({
      queryKey: [projectManagementOverviewKey, userId, projectManagementSlugId],
    });
  }

  async function finish(action: Change["action"], userId: string) {
    const closed = !change;
    status = {
      add: m.project_ownership_added,
      invite: m.project_ownership_invited,
      remove: m.project_ownership_removed,
      cancel: m.project_ownership_cancelled,
    }[action]();
    error = "";
    change = undefined;
    check = undefined;
    refreshRelated({ userId });
    if (closed) {
      await tick();
      if (active(userId)) document.getElementById(id)?.focus();
    }
  }

  async function checkOutcome() {
    const pending = check;
    const { client, userId } = session;
    if (!pending || !client || !userId || checking || !active(userId)) return;
    checking = true;
    const action = pending.change;
    try {
      if (action.action === "cancel") {
        const revoked = await checkProjectOwnershipCancellation({
          client,
          invitationSlugId: action.invitationSlugId,
        });
        if (!active(userId)) return;
        if (revoked) await finish(action.action, userId);
        else error = m.project_ownership_unconfirmed();
        return;
      }
      const read = await ownership.refetch({ throwOnError: true });
      if (!active(userId) || !read.isSuccess) return;
      const state = read.data;
      const organizationSlugId = action.targetSlugId;
      const owned = state.owners.some(
        (owner) => owner.organizationSlugId === organizationSlugId,
      );
      if (
        (action.action === "add" && owned) ||
        (action.action === "remove" && !owned) ||
        (action.action === "invite" &&
          state.invitations.some(
            ({ sender, recipient }) =>
              sender.organizationSlugId === pending.senderSlugId &&
              recipient.organizationSlugId === organizationSlugId,
          ))
      ) {
        await finish(action.action, userId);
        return;
      }
      error = m.project_ownership_unconfirmed();
    } catch (cause) {
      if (!active(userId)) return;
      session.reportSessionError(cause);
      error = m.project_ownership_unconfirmed();
    } finally {
      checking = false;
    }
  }

  async function submit() {
    const current = change;
    const { client, userId } = session;
    if (
      !client ||
      !userId ||
      !current ||
      !target ||
      working ||
      check ||
      !active(userId)
    )
      return;
    submitting = true;
    error = "";
    const actingSlugId = sender?.organizationSlugId;
    try {
      if (current.action === "cancel") {
        await decideProjectOwnership({
          client,
          body: {
            invitationSlugId: current.invitationSlugId,
            decision: "cancel",
          },
        });
      } else {
        if (!actingSlugId) return;
        const data = await changeProjectOwnership({
          client,
          body: {
            projectManagementSlugId,
            senderSlugId: actingSlugId,
            targetSlugId: current.targetSlugId,
            action: current.action,
          },
        });
        if (!active(userId)) return;
        if (
          data.status === "already_owner" ||
          (data.status === "pending" &&
            (current.action === "add" || !data.invitationSlugId))
        ) {
          error =
            data.status === "already_owner"
              ? m.project_ownership_already_owner()
              : m.project_ownership_pending();
          change = undefined;
          refreshRelated({ userId, restage: true });
          return;
        }
      }
      if (active(userId)) await finish(current.action, userId);
    } catch (cause) {
      if (!active(userId)) return;
      session.reportSessionError(cause);
      if (isUncertainWrite(cause)) {
        check = { change: current, senderSlugId: actingSlugId };
        await checkOutcome();
      } else {
        const restage = hasHttpStatus(cause, [401, 403, 404, 409]);
        if (restage) change = undefined;
        refreshRelated({ userId, restage });
        error = m.project_ownership_action_failed();
      }
    } finally {
      submitting = false;
    }
  }
</script>

{#snippet identity(org: Organization)}
  <div class="flex flex-wrap items-center gap-2">
    <bdi>{ownershipOrganizationLabel(org)}</bdi>
    {#if org.organizationHandle}
      <Button
        variant="quiet"
        size="control"
        href={exploreOrganizationHref(org.organizationHandle)}
        aria-label={`${m.project_ownership_profile()}: ${org.name}`}
        >{m.project_ownership_profile()}</Button
      >
    {/if}
  </div>
{/snippet}

<section
  class="grid gap-3 border-t border-sky-lighter pt-6"
  aria-labelledby={id}
>
  <h2 {id} tabindex="-1" class="text-lg font-semibold"
    >{m.project_create_owner_heading()}</h2
  >
  {#if ownership.isError}
    <div class="flex flex-wrap items-center gap-2">
      <p role="status">{m.project_create_options_error()}</p>
      <Button
        type="button"
        variant="neutral"
        size="control"
        loading={ownership.isFetching}
        onclick={() => void ownership.refetch()}>{m.auth_retry()}</Button
      >
    </div>
  {:else if !saved}
    <Skeleton class="h-14 w-full rounded-xl" />
  {/if}
  {#if saved}
    <p class="text-ink-light">{m.project_ownership_equal_rights()}</p>
    <ul
      class="divide-y divide-sky-lighter rounded-xl border border-sky-lighter"
      aria-label={m.project_ownership_active()}
    >
      {#each saved.owners as owner (owner.organizationSlugId)}
        <li class="flex flex-wrap items-center justify-between gap-2 p-3">
          {@render identity(owner)}
          {#if senders.length && saved.owners.length > 1}
            <Button
              type="button"
              variant="danger"
              size="control"
              aria-haspopup="dialog"
              disabled={working || !!check}
              onclick={(event: MouseEvent) => {
                confirm(
                  { action: "remove", targetSlugId: owner.organizationSlugId },
                  event,
                );
              }}>{m.project_ownership_remove()}</Button
            >
          {/if}
        </li>
      {/each}
    </ul>
    {#if senders.length}
      {#if saved.owners.length === 1}
        <p class="text-sm text-ink-light">{m.project_ownership_last_owner()}</p>
      {/if}
      <h3 class="font-semibold">{m.project_ownership_pending()}</h3>
      {#if saved.invitations.length}
        <ul class="grid gap-2">
          {#each saved.invitations as invitation (invitation.invitationSlugId)}
            <li class="grid gap-2 rounded-xl border border-sky-lighter p-3">
              <p
                >{m.project_ownership_invitation_summary({
                  sender: ownershipOrganizationLabel(invitation.sender),
                  recipient: ownershipOrganizationLabel(invitation.recipient),
                })}</p
              >
              <OrganizationInvitationDates
                createdAt={Date.parse(invitation.createdAt)}
                expiresAt={Date.parse(invitation.expiresAt)}
              />
              <Button
                type="button"
                variant="neutral"
                size="control"
                class="justify-self-start"
                aria-haspopup="dialog"
                disabled={working || !!check}
                onclick={(event: MouseEvent) => {
                  confirm(
                    {
                      action: "cancel",
                      invitationSlugId: invitation.invitationSlugId,
                    },
                    event,
                  );
                }}>{m.project_ownership_cancel()}</Button
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p>{m.project_ownership_no_pending()}</p>
      {/if}
      <SearchField
        label={m.project_ownership_search()}
        bind:value={search}
        bind:ref={searchInput}
        maxlength={200}
        onkeydown={(event: KeyboardEvent) => {
          if (event.key === "Enter") event.preventDefault();
        }}
      />
      {#if searchText}
        {#if results.isError}
          <div class="flex flex-wrap items-center gap-2">
            <p role="status">{m.project_create_options_error()}</p>
            <Button
              type="button"
              variant="neutral"
              size="control"
              loading={results.isFetching}
              onclick={() => void results.refetch()}>{m.auth_retry()}</Button
            >
          </div>
        {:else if !matches}
          <Skeleton class="h-14 w-full rounded-xl" />
        {:else if matches.length === 0}
          <p role="status">{m.project_ownership_no_matches()}</p>
        {/if}
        {#if matches?.length}
          <ul
            class="
              divide-y divide-sky-lighter rounded-xl border border-sky-lighter
            "
            aria-label={m.project_ownership_results()}
          >
            {#each matches as match (match.organizationSlugId)}
              {@const action = match.action}
              <li class="flex flex-wrap items-center justify-between gap-2 p-3">
                {@render identity(match)}
                {#if action === "add" || action === "invite"}
                  <Button
                    type="button"
                    variant="neutral"
                    size="control"
                    aria-haspopup="dialog"
                    disabled={working || !!check}
                    onclick={(event: MouseEvent) => {
                      confirm(
                        { action, targetSlugId: match.organizationSlugId },
                        event,
                      );
                    }}>{labels[action]()}</Button
                  >
                {:else}
                  <span
                    >{action === "owner"
                      ? m.project_ownership_already_owner()
                      : m.project_ownership_pending()}</span
                  >
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    {/if}
  {/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if error && !change}<p role="alert">{error}</p>{/if}
  {#if check && !change}
    <Button
      type="button"
      variant="neutral"
      size="control"
      class="justify-self-start"
      loading={checking}
      onclick={() => void checkOutcome()}>{m.auth_retry()}</Button
    >
  {/if}
</section>

{#if change}
  {@const action = change.action}
  <Dialog
    bind:open={
      () => change !== undefined,
      (open) => {
        if (!open) close();
      }
    }
    title={labels[change.action]()}
    description={change.action === "remove" && target
      ? m.project_ownership_remove_warning({
          name: ownershipOrganizationLabel(target),
        })
      : m.project_ownership_equal_rights()}
    closeLabel={m.workspace_dialog_close()}
    closeDisabled={working}
    dir={getTextDirection()}
    contentProps={{
      onCloseAutoFocus: restoreFocus,
      escapeKeydownBehavior: working ? "ignore" : "close",
      interactOutsideBehavior: working ? "ignore" : "close",
    }}
  >
    <div class="grid gap-3">
      {#if target && change.action !== "cancel" && (senders.length > 1 || !sender)}
        <Select
          type="single"
          variant="field"
          dir={getTextDirection()}
          label={m.project_ownership_sending_organization()}
          placeholder={m.project_create_choose_organization()}
          items={senders.map((org) => ({
            value: org.organizationSlugId,
            label: ownershipOrganizationLabel(org),
          }))}
          bind:value={senderSlugId}
          disabled={working || !!check}
        />
      {:else if target}
        {@const acting =
          change.action === "cancel" ? invitation?.sender : sender}
        {#if acting}
          <p
            >{m.project_ownership_sending_organization()}:
            <bdi>{ownershipOrganizationLabel(acting)}</bdi></p
          >
        {/if}
      {/if}
      {#if target}<p
          >{m.project_ownership_target_organization()}:
          <bdi>{ownershipOrganizationLabel(target)}</bdi></p
        >{:else if !working && !error}<p role="status"
          >{m.project_ownership_action_failed()}</p
        >{/if}
      {#if error}<p role="alert">{error}</p>{/if}
    </div>
    {#snippet footer()}
      <Button
        type="button"
        variant="neutral"
        size="control"
        disabled={working}
        onclick={close}>{m.project_create_cancel()}</Button
      >
      <Button
        type="button"
        variant={action === "remove" ? "danger" : "solid"}
        size="control"
        loading={working}
        disabled={(!check && (!target || (action !== "cancel" && !sender))) ||
          working}
        onclick={() => (check ? void checkOutcome() : void submit())}
        >{check ? m.auth_retry() : m.auth_confirm()}</Button
      >
    {/snippet}
  </Dialog>
{/if}
