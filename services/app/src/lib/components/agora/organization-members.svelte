<script lang="ts">
  import type {
    Organization,
    OrganizationWorkspace,
  } from "#lib/api/agora/organization-workspace.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Select from "$ui/shared/select.svelte";

  import {
    type OrganizationRole,
    organizationRoleValues,
  } from "../../../../../shared/src/organizationAccess.js";
  import OrganizationInvitationDates from "./organization-invitation-dates.svelte";
  import { roleLabel } from "./organization-links.js";

  let {
    workspace,
    org,
  }: { workspace: OrganizationWorkspace; org: Organization } = $props();
  const canManage = $derived(workspace.canManageMembers(org));
  const protectedAdmin = $derived(
    canManage ? workspace.soleAdminId(org) : undefined,
  );
  const pending = $derived(workspace.pendingInvitations(org.organizationSlug));
  const items = $derived(
    organizationRoleValues.map((role) => ({
      value: role,
      label: roleLabel[role](),
    })),
  );
  let email = $state("");
  let role = $state<OrganizationRole>("manager");
  let feedback = $state("");
  let decision = $state.raw<
    | { kind: "revoke"; id: string }
    | { kind: "remove"; userId: string }
    | { kind: "role"; userId: string; role: OrganizationRole }
  >();
  const confirmation = $derived.by(() => {
    const action = decision;
    if (!action || !canManage) return;
    if (action.kind === "revoke") {
      // Do not retain or show the delivery address after the offer expires.
      const offer = pending.find((offer) => offer.id === action.id);
      if (offer)
        return {
          label: m.org_revoke(),
          detail: m.org_confirm_revoke({ email: offer.email }),
          confirm: () => {
            workspace.revoke(action.id);
          },
        };
      return;
    }
    const member = org.members.find(
      (member) => member.userId === action.userId,
    );
    if (!member || member.userId === protectedAdmin) return;
    if (action.kind === "remove")
      return {
        label: m.org_remove(),
        detail: m.org_remove_member({ name: member.username }),
        confirm: () => {
          workspace.removeMember({ org, member });
        },
      };
    return {
      label: m.org_change_role(),
      detail: m.org_confirm_role({
        name: `@${member.username}`,
        role: roleLabel[action.role](),
      }),
      confirm: () => {
        workspace.changeRole({ org, member, role: action.role });
      },
    };
  });
  const dir = $derived(getTextDirection());
  function invite(event: SubmitEvent) {
    event.preventDefault();
    const result = workspace.invite({
      organizationSlug: org.organizationSlug,
      email,
      role,
    });
    if (result === "pending") {
      email = "";
      feedback = m.org_invited();
    } else
      feedback =
        result === "role-conflict"
          ? m.org_invite_role_conflict()
          : m.org_invite_error();
  }
</script>

<Panel description={m.org_roster_hint()}>
  <ul aria-label={m.org_members()} class="divide-y divide-sky-lighter">
    {#each org.members as member (member.userId)}
      <li class="flex flex-wrap items-center justify-between gap-3 py-3">
        <div class="min-w-0 wrap-anywhere"
          ><p class="font-semibold"
            >@{member.username}
            {member.userId === workspace.userId ? `· ${m.org_you()}` : ""}</p
          >{#if member.email}<p><bdi>{member.email}</bdi></p>{/if}</div
        >
        {#if canManage && member.userId !== protectedAdmin}
          <div class="flex flex-wrap items-center gap-2">
            <Select
              type="single"
              {dir}
              {items}
              placeholder={m.org_role()}
              triggerProps={{
                "aria-label": m.org_role_for({ name: `@${member.username}` }),
              }}
              bind:value={
                () => member.role,
                (next: OrganizationRole | undefined) => {
                  if (!next || next === member.role) return;
                  decision = {
                    kind: "role",
                    userId: member.userId,
                    role: next,
                  };
                }
              }
            />
            <Button
              size="control"
              variant="neutral"
              aria-label={m.org_remove_member({ name: member.username })}
              onclick={() => {
                decision = { kind: "remove", userId: member.userId };
              }}>{m.org_remove()}</Button
            >
          </div>
        {:else}
          <div class="text-end"
            ><p>{roleLabel[member.role]()}</p>{#if canManage}<small
                >{m.org_last_admin()}</small
              >{/if}</div
          >
        {/if}
      </li>
    {/each}
  </ul>
</Panel>
{#if canManage}
  <Panel title={m.org_invite_someone()} description={m.org_invite_hint()}>
    <form onsubmit={invite} class="grid gap-4">
      <Field
        label={m.org_email()}
        bind:value={email}
        inputProps={{
          type: "email",
          required: true,
          maxlength: 254,
          autocomplete: "off",
        }}
        placeholder="person@example.org"
      />
      <Select
        type="single"
        {dir}
        {items}
        label={m.org_role()}
        placeholder={m.org_role()}
        value={role}
        onValueChange={(next: OrganizationRole | undefined) => {
          if (next) role = next;
        }}
      />
      <Button class="justify-self-start" variant="solid" type="submit"
        >{m.org_invite()}</Button
      >
      {#if feedback}<p role="status">{feedback}</p>{/if}
    </form></Panel
  >
  <Panel title={m.org_pending()}>
    {#if pending.length}
      <ul aria-label={m.org_pending()} class="grid gap-3">
        {#each pending as invitation (invitation.id)}
          <li class="flex flex-wrap items-center justify-between gap-2">
            <div class="grid min-w-0 gap-1">
              <p class="wrap-anywhere">{invitation.email}</p>
              <small>{roleLabel[invitation.role]()}</small>
              <OrganizationInvitationDates
                createdAt={invitation.createdAt}
                expiresAt={invitation.expiresAt}
              />
            </div>
            <Button
              size="control"
              variant="neutral"
              onclick={() => {
                decision = { kind: "revoke", id: invitation.id };
              }}>{m.org_revoke()}</Button
            >
          </li>
        {/each}
      </ul>
    {:else}<p>{m.org_no_pending()}</p>{/if}
  </Panel>
{/if}
{#if confirmation}
  <Dialog
    bind:open={
      () => !!confirmation,
      (open) => {
        if (!open) decision = undefined;
      }
    }
    {dir}
    title={confirmation.label}
    description={confirmation.detail}
    closeLabel={m.workspace_dialog_close()}
  >
    {#snippet footer()}
      <Button
        variant="neutral"
        onclick={() => {
          decision = undefined;
        }}>{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        onclick={() => {
          confirmation?.confirm();
          decision = undefined;
        }}>{confirmation?.label}</Button
      >
    {/snippet}
  </Dialog>
{/if}
