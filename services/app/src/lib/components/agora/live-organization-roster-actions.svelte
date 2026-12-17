<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, untrack } from "svelte";

  import {
    ApiRequestError,
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    postApiV1OrganizationInvitationsRevoke,
    postApiV1OrganizationInvitationsStatus,
    postApiV1OrganizationMembershipsList,
    postApiV1OrganizationMembersRemove,
  } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1OrganizationInvitationsStatusResponse } from "#lib/api/generated/types.gen.js";
  import {
    changeOrganizationMemberRole,
    checkOrganizationInvitationEmail,
    createOrganizationInvitation,
    type OrganizationPendingInvitations,
    organizationPendingInvitationsQueryOptions,
    type OrganizationRoster,
    organizationRosterQueryOptions,
  } from "#lib/api/organization-roster.js";
  import { confirmWrite } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatExactTime } from "$logic/shared/relative-time.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Select from "$ui/shared/select.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import {
    type OrganizationRole,
    organizationRoleValues,
  } from "../../../../../shared/src/organizationAccess.js";
  import {
    normalizeEmail,
    zodEmail,
  } from "../../../../../shared/src/types/zod-email.js";
  import { roleLabel } from "./organization-links.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  type Member = OrganizationRoster["members"][number];
  interface MemberTarget {
    organizationMembershipSlugId: string;
    expectedRole: OrganizationRole;
    isViewer: boolean;
  }
  type Removal =
    | ({ kind: "remove" } & MemberTarget)
    | { kind: "revoke"; invitationSlugId: string };
  type Decision =
    Removal | ({ kind: "role"; role: OrganizationRole } & MemberTarget);
  type Write =
    { kind: "invite"; email: string; role: OrganizationRole } | Decision;
  interface Attempt {
    write: Write;
    phase: "saving" | "checking" | "uncertain";
    rejected?: true;
  }
  interface AccountOrganization {
    userId: string;
    organizationSlugId: string;
  }

  let {
    roster,
    userId,
    pending,
    pendingFailed,
    pendingLoading,
    recheckSelfAccess,
    onleft,
    ondenied,
    children,
  }: {
    roster: OrganizationRoster;
    userId: string;
    pending: OrganizationPendingInvitations | undefined;
    pendingFailed: boolean;
    pendingLoading: boolean;
    recheckSelfAccess: (
      input: AccountOrganization & { role?: OrganizationRole },
    ) => void;
    ondenied: (input: AccountOrganization) => void;
    onleft: (input: AccountOrganization) => void;
    children: Snippet<[Snippet<[Member]>]>;
  } = $props();

  const session = getProjectManagementSession();
  const cache = useQueryClient();
  // The parent keys this private form by account. Pin the original owner for
  // in-flight replies even before Svelte has torn down the old keyed block.
  const accountOrganization = untrack(() => ({
    userId,
    organizationSlugId: roster.organizationSlugId,
  }));
  const { organizationSlugId } = accountOrganization;
  const scope = $derived({
    client: session.client,
    getUserId: () => session.userId,
    onSessionError: session.reportSessionError,
    organizationSlugId,
  });
  const rosterOptions = $derived(organizationRosterQueryOptions(scope));
  const pendingOptions = $derived(
    organizationPendingInvitationsQueryOptions(scope),
  );
  const dir = $derived(getTextDirection());
  const locale = $derived(getLocale());
  const items = $derived(
    organizationRoleValues.map((role) => ({
      value: role,
      label: roleLabel[role](),
    })),
  );
  const lifecycle = new AbortController();
  let emailCheck: AbortController | undefined;
  onDestroy(() => {
    lifecycle.abort();
    emailCheck?.abort();
  });

  let email = $state("");
  const emailFeedbackId = $props.id();
  const parsedEmail = $derived(zodEmail.safeParse(normalizeEmail(email)));
  let submittedEmail = $state(false);
  let emailRejection = $state<"invalid" | "disposable">();
  const emailError = $derived(
    emailRejection === "disposable"
      ? m.auth_disposable()
      : emailRejection === "invalid" ||
          ((email.length > 0 || submittedEmail) && !parsedEmail.success)
        ? m.org_invite_email_invalid()
        : undefined,
  );
  let inviteRole = $state<OrganizationRole>("manager");
  let decision = $state.raw<Decision>();
  let attempt = $state.raw<Attempt>();
  let inviteFeedback = $state<
    "pending" | "invalid" | "conflict" | "limit" | "failed"
  >();
  let roleFeedback = $state<"saved" | "conflict" | "last-admin" | "failed">();
  let removalFeedback = $state<"removed" | "revoked" | "accepted" | "closed">();
  const confirmation = $derived.by(() => {
    const change = decision;
    if (!change) return;
    if (change.kind === "revoke") {
      const offer = pending?.invitations.find(
        (row) => row.invitationSlugId === change.invitationSlugId,
      );
      if (!offer) return;
      return {
        title: m.org_revoke(),
        detail: m.org_confirm_revoke({ email: offer.email }),
      };
    }
    const member = roster.members.find(
      (member) =>
        member.edit?.organizationMembershipSlugId ===
          change.organizationMembershipSlugId &&
        member.edit.canChangeRole &&
        member.role === change.expectedRole,
    );
    if (!member) return;
    const name = `@${member.username}`;
    if (change.kind === "role")
      return {
        title: m.org_change_role(),
        detail: m.org_confirm_role({ name, role: roleLabel[change.role]() }),
      };
    return change.isViewer
      ? {
          title: m.org_leave(),
          detail: m.org_confirm_leave({ organization: roster.name }),
        }
      : { title: m.org_remove(), detail: m.org_confirm_remove({ name }) };
  });
  const isCurrent = () =>
    !lifecycle.signal.aborted &&
    accountOrganization.userId === session.userId &&
    organizationSlugId === roster.organizationSlugId;
  const exactRoster = $derived({
    queryKey: rosterOptions.queryKey,
    exact: true,
  });
  const exactPending = $derived({
    queryKey: pendingOptions.queryKey,
    exact: true,
  });

  export function blocksRefresh() {
    return attempt !== undefined || confirmation !== undefined;
  }

  function cancelEmailCheck() {
    emailCheck?.abort();
    emailCheck = undefined;
  }

  function updateEmail(value: string) {
    if (value === email) return;
    cancelEmailCheck();
    email = value;
    emailRejection = undefined;
    inviteFeedback = undefined;
  }

  async function checkEmail() {
    const client = session.client;
    const parsed = parsedEmail;
    if (
      !client ||
      !parsed.success ||
      attempt ||
      confirmation ||
      emailCheck ||
      !isCurrent()
    )
      return;
    const controller = new AbortController();
    emailCheck = controller;
    try {
      const { status } = await checkOrganizationInvitationEmail({
        client,
        body: { organizationSlugId, email: parsed.data },
        signal: controller.signal,
      });
      if (emailCheck !== controller || !isCurrent()) return;
      emailRejection = status === "allowed" ? undefined : status;
    } catch (error) {
      if (emailCheck !== controller || !isCurrent()) return;
      session.reportSessionError(error);
      // A transport failure leaves the draft usable; a denial revokes the
      // cached admin view just as it would on submit.
      if (hasHttpStatus(error, 401) || hasHttpStatus(error, 403))
        ondenied(accountOrganization);
    } finally {
      if (emailCheck === controller) emailCheck = undefined;
    }
  }

  function invite(event: SubmitEvent) {
    event.preventDefault();
    if (attempt || !pending) return;
    submittedEmail = true;
    const parsed = parsedEmail;
    if (!parsed.success || emailRejection) return;
    cancelEmailCheck();
    void submit({ kind: "invite", email: parsed.data, role: inviteRole });
  }

  function inviteConfirmed() {
    updateEmail("");
    submittedEmail = false;
    inviteFeedback = "pending";
  }

  async function resolveRemoval(write: Removal, checkOnly: boolean) {
    const client = session.client;
    if (!client || !isCurrent()) return;
    attempt = { write, phase: checkOnly ? "checking" : "saving" };
    const signal = lifecycle.signal;
    const request = { client, signal, throwOnError: true } as const;
    const onReadError = (error: unknown) => {
      if (!isCurrent()) return;
      session.reportSessionError(error);
      if (hasHttpStatus(error, 401) || hasHttpStatus(error, 403))
        ondenied(accountOrganization);
    };
    try {
      if (write.kind === "revoke") {
        const body = {
          organizationSlugId,
          invitationSlugId: write.invitationSlugId,
        };
        let result: PostApiV1OrganizationInvitationsStatusResponse | undefined;
        const confirmed = await confirmWrite({
          signal,
          onReadError,
          write: checkOnly
            ? undefined
            : async () => {
                result = (
                  await postApiV1OrganizationInvitationsRevoke({
                    ...request,
                    body,
                  })
                ).data;
              },
          read: async () => {
            result = (
              await postApiV1OrganizationInvitationsStatus({ ...request, body })
            ).data;
            return result.status !== "pending";
          },
        });
        if (!isCurrent()) return;
        if (!confirmed || !result || result.status === "pending") {
          attempt = { write, phase: "uncertain" };
          return;
        }
        removalFeedback =
          result.status === "revoked" || result.status === "accepted"
            ? result.status
            : "closed";
        void cache.cancelQueries(exactPending);
        cache.setQueryData(
          exactPending.queryKey,
          (previous) =>
            previous && {
              invitations: previous.invitations.filter(
                (row) => row.invitationSlugId !== write.invitationSlugId,
              ),
            },
        );
        if (result.status === "accepted")
          void cache.invalidateQueries(exactRoster);
      } else {
        const { organizationMembershipSlugId, expectedRole } = write;
        const confirmed = await confirmWrite({
          signal,
          onReadError,
          write: checkOnly
            ? undefined
            : async () => {
                const { data } = await postApiV1OrganizationMembersRemove({
                  ...request,
                  body: {
                    organizationSlugId,
                    organizationMembershipSlugId,
                    expectedRole,
                  },
                });
                if (
                  data.organizationMembershipSlugId !==
                  organizationMembershipSlugId
                )
                  throw new ApiRequestError({ kind: "invalid-response" });
              },
          read: async () => {
            if (write.isViewer) {
              const { data } = await postApiV1OrganizationMembershipsList({
                ...request,
                body: {},
              });
              if (!isCurrent()) return false;
              const membership = data.organizations.find(
                (row) => row.organizationSlugId === organizationSlugId,
              );
              // A competing demotion can win even if the leave reply was lost.
              // Discard admin-only data before refreshing the member view.
              if (membership && membership.role !== "admin")
                ondenied(accountOrganization);
              return membership === undefined;
            }
            await cache.cancelQueries(exactRoster);
            if (!isCurrent()) return false;
            const observed = await cache.query({
              ...rosterOptions,
              retry: false,
              staleTime: 0,
            });
            return (
              observed?.viewerRole === "admin" &&
              !observed.members.some(
                (row) =>
                  row.edit?.organizationMembershipSlugId ===
                  organizationMembershipSlugId,
              )
            );
          },
        });
        if (!isCurrent()) return;
        if (!confirmed) {
          attempt = { write, phase: "uncertain" };
          return;
        }
        if (write.isViewer) {
          onleft(accountOrganization);
          return;
        }
        removalFeedback = "removed";
        void cache.cancelQueries(exactRoster);
        cache.setQueryData(
          exactRoster.queryKey,
          (previous) =>
            previous && {
              ...previous,
              members: previous.members.filter(
                (row) =>
                  row.edit?.organizationMembershipSlugId !==
                  organizationMembershipSlugId,
              ),
            },
        );
        void cache.invalidateQueries(exactRoster);
        // The server may also have closed offers to other addresses on this account.
        void cache.resetQueries(exactPending);
      }
      inviteFeedback = undefined;
      attempt = undefined;
      if (write.kind === "revoke") void cache.invalidateQueries(exactPending);
    } catch (error) {
      if (!isCurrent()) return;
      session.reportSessionError(error);
      if (hasHttpStatus(error, 401) || hasHttpStatus(error, 403)) {
        ondenied(accountOrganization);
      } else if (write.kind === "remove" && hasHttpStatus(error, 409)) {
        await check({ write, rejected: true });
        return;
      } else roleFeedback = "failed";
      attempt = undefined;
    }
  }

  async function check({
    write,
    rejected,
  }: Pick<Attempt, "write" | "rejected">) {
    if (write.kind === "revoke" || (write.kind === "remove" && !rejected)) {
      await resolveRemoval(write, true);
      return;
    }
    attempt = { write, phase: "checking", rejected };
    try {
      if (write.kind === "invite") {
        await cache.cancelQueries(exactPending);
        if (!isCurrent()) return;
        const observed = await cache.query({
          ...pendingOptions,
          staleTime: 0,
        });
        if (!isCurrent()) return;
        // The parent drops these controls when the pending read is denied.
        if (observed === null) return;
        const offered = observed.invitations.find(
          (entry) => entry.email === write.email,
        );
        if (offered?.role === write.role) {
          inviteConfirmed();
          attempt = undefined;
          return;
        }
        if (offered) {
          inviteFeedback = "conflict";
          attempt = undefined;
          return;
        }
      } else {
        await cache.cancelQueries(exactRoster);
        if (!isCurrent()) return;
        const observed = await cache.query({
          ...rosterOptions,
          staleTime: 0,
        });
        if (accountOrganization.userId !== session.userId) return;
        if (
          write.kind === "role" &&
          !rejected &&
          write.isViewer &&
          observed?.viewerRole === write.role
        ) {
          recheckSelfAccess({ ...accountOrganization, role: write.role });
          return;
        }
        if (!isCurrent()) return;
        if (observed?.viewerRole !== "admin") {
          ondenied(accountOrganization);
          return;
        }
        const member = observed.members.find(
          (member) =>
            member.edit?.organizationMembershipSlugId ===
            write.organizationMembershipSlugId,
        );
        if (!rejected && member?.role === write.expectedRole) {
          attempt = { write, phase: "uncertain" };
          return;
        }
        roleFeedback =
          write.kind === "role" && !rejected && member?.role === write.role
            ? "saved"
            : member?.role === "admin" && member.edit?.canChangeRole === false
              ? "last-admin"
              : "conflict";
        attempt = undefined;
        return;
      }
    } catch {
      // The signed read handles retry and session errors. It cannot safely
      // infer the outcome from old cache data after a failed request.
    }
    if (isCurrent()) attempt = { write, phase: "uncertain", rejected };
  }

  async function submit(write: Write) {
    const client = session.client;
    if (!client || !isCurrent() || attempt) return;
    removalFeedback = undefined;
    roleFeedback = undefined;
    if (write.kind === "remove" || write.kind === "revoke") {
      await resolveRemoval(write, false);
      return;
    }
    attempt = { write, phase: "saving" };
    if (write.kind === "invite") inviteFeedback = undefined;
    try {
      if (write.kind === "invite") {
        const result = await createOrganizationInvitation({
          client,
          body: { organizationSlugId, email: write.email, role: write.role },
          signal: lifecycle.signal,
        });
        if (!isCurrent()) return;
        if (result.kind === "rejected") {
          emailRejection = result.status;
          attempt = undefined;
          return;
        }
        const data = result.invitation;
        await cache.cancelQueries(exactPending);
        if (!isCurrent()) return;
        cache.setQueryData(
          exactPending.queryKey,
          (previous) =>
            previous && {
              invitations: [
                ...previous.invitations.filter(
                  (row) => row.invitationSlugId !== data.invitationSlugId,
                ),
                data,
              ],
            },
        );
        inviteConfirmed();
        void cache.invalidateQueries(exactPending);
      } else {
        const data = await changeOrganizationMemberRole({
          client,
          body: {
            organizationSlugId,
            organizationMembershipSlugId: write.organizationMembershipSlugId,
            expectedRole: write.expectedRole,
            role: write.role,
          },
          signal: lifecycle.signal,
        });
        await cache.cancelQueries(exactRoster);
        if (!isCurrent()) return;
        if (write.isViewer) {
          // A successful self-demotion is enough to revoke admin UI now.
          void cache.cancelQueries(exactPending);
          cache.setQueryData(exactPending.queryKey, null);
          recheckSelfAccess({ ...accountOrganization, role: data.role });
        }
        cache.setQueryData(
          exactRoster.queryKey,
          (previous) =>
            previous && {
              ...previous,
              viewerRole: write.isViewer ? data.role : previous.viewerRole,
              members: previous.members.map((member) => {
                const { edit, ...row } = member;
                if (
                  edit?.organizationMembershipSlugId ===
                  data.organizationMembershipSlugId
                )
                  row.role = data.role;
                return write.isViewer ? row : { ...row, edit };
              }),
            },
        );
        roleFeedback = "saved";
        void cache.invalidateQueries(exactRoster);
      }
      attempt = undefined;
    } catch (error) {
      if (!isCurrent()) return;
      session.reportSessionError(error);
      if (hasHttpStatus(error, [401, 403, 404])) {
        ondenied(accountOrganization);
        attempt = undefined;
      } else if (
        isUncertainWrite(error) ||
        (write.kind === "role" && hasHttpStatus(error, 409))
      ) {
        if (write.kind === "role" && write.isViewer)
          recheckSelfAccess(accountOrganization);
        await check({
          write,
          rejected: hasHttpStatus(error, 409) || undefined,
        });
      } else {
        if (write.kind === "invite") {
          inviteFeedback = hasHttpStatus(error, 409)
            ? "conflict"
            : hasHttpStatus(error, 429)
              ? "limit"
              : hasHttpStatus(error, 400)
                ? "invalid"
                : "failed";
        } else roleFeedback = "failed";
        attempt = undefined;
      }
    }
  }

  function confirm() {
    if (!decision || !confirmation) return;
    const write = decision;
    decision = undefined;
    void submit(write);
  }
</script>

{#snippet roleControl(member: Member)}
  {@const edit = member.edit}
  {#if edit?.canChangeRole}
    <div class="flex flex-wrap items-center gap-2">
      <Select
        type="single"
        {dir}
        {items}
        placeholder={m.org_role()}
        disabled={attempt !== undefined}
        triggerProps={{
          "aria-label": m.org_role_for({ name: `@${member.username}` }),
        }}
        bind:value={
          () => member.role,
          (next: OrganizationRole | undefined) => {
            if (!next || next === member.role || attempt) return;
            cancelEmailCheck();
            decision = {
              kind: "role",
              organizationMembershipSlugId: edit.organizationMembershipSlugId,
              expectedRole: member.role,
              role: next,
              isViewer: member.isViewer,
            };
          }
        }
      />
      <Button
        variant="danger"
        size="control"
        disabled={attempt !== undefined}
        aria-label={member.isViewer
          ? m.org_leave()
          : `${m.org_remove()} @${member.username}`}
        onclick={() => {
          cancelEmailCheck();
          decision = {
            kind: "remove",
            organizationMembershipSlugId: edit.organizationMembershipSlugId,
            expectedRole: member.role,
            isViewer: member.isViewer,
          };
        }}>{member.isViewer ? m.org_leave() : m.org_remove()}</Button
      >
    </div>
  {:else}
    <div class="text-end">
      <p>{roleLabel[member.role]()}</p>
      {#if edit && member.role === "admin"}<small>{m.org_last_admin()}</small
        >{/if}
    </div>
  {/if}
{/snippet}

{@render children(roleControl)}
{#if roleFeedback}
  <p role="status">
    {roleFeedback === "saved"
      ? m.org_role_saved()
      : roleFeedback === "conflict"
        ? m.org_role_conflict()
        : roleFeedback === "last-admin"
          ? m.org_last_admin()
          : m.authoring_action_failed()}
  </p>
{/if}
{#if removalFeedback === "removed"}
  <p role="status">{m.org_member_removed()}</p>
{/if}

<Panel title={m.org_invite_someone()} description={m.org_invite_hint()}>
  <form onsubmit={invite} novalidate class="grid gap-4">
    <Field
      label={m.org_email()}
      bind:value={() => email, updateEmail}
      inputProps={{
        type: "email",
        required: true,
        maxlength: 254,
        autocomplete: "off",
        disabled: attempt !== undefined,
        onblur: () => void checkEmail(),
        "aria-invalid": emailError ? true : undefined,
        "aria-describedby": emailError ? emailFeedbackId : undefined,
      }}
      placeholder="person@example.org"
    >
      {#snippet footerAction()}
        <small
          id={emailFeedbackId}
          role="status"
          class="text-sm text-red-darkest"
        >
          {emailError}
        </small>
      {/snippet}
    </Field>
    <Select
      type="single"
      {dir}
      {items}
      label={m.org_role()}
      placeholder={m.org_role()}
      disabled={attempt !== undefined}
      value={inviteRole}
      onValueChange={(next: OrganizationRole | undefined) => {
        if (next) inviteRole = next;
      }}
    />
    <Button
      class="justify-self-start"
      variant="solid"
      type="submit"
      loading={attempt?.write.kind === "invite" &&
        attempt.phase !== "uncertain"}
      disabled={attempt !== undefined ||
        !pending ||
        emailRejection !== undefined}>{m.org_invite()}</Button
    >
    {#if inviteFeedback}
      <p role="status">
        {inviteFeedback === "pending"
          ? m.org_invited()
          : inviteFeedback === "invalid"
            ? m.org_invite_error()
            : inviteFeedback === "conflict"
              ? m.org_invite_conflicting_role()
              : inviteFeedback === "limit"
                ? m.org_invite_limit()
                : m.authoring_action_failed()}
      </p>
    {/if}
  </form>
</Panel>

{#if attempt?.phase === "uncertain"}
  <div class="flex flex-wrap items-center gap-3">
    <p role="status"
      >{attempt.rejected ? m.org_role_conflict() : m.org_write_uncertain()}</p
    >
    <Button
      variant="neutral"
      size="control"
      onclick={() => {
        if (attempt?.phase === "uncertain") void check(attempt);
      }}>{m.org_check_again()}</Button
    >
  </div>
{:else if attempt && attempt.write.kind !== "invite"}
  <p role="status" class="flex items-center gap-2">
    <Spinner />
    {m.project_workspace_settings_saving()}
  </p>
{/if}

<Panel title={m.org_pending()}>
  {#if removalFeedback && removalFeedback !== "removed"}
    <p role="status"
      >{removalFeedback === "revoked"
        ? m.org_revoked()
        : removalFeedback === "accepted"
          ? m.org_already_accepted()
          : m.org_offer_closed()}</p
    >
  {/if}
  {#if pendingFailed && attempt?.phase !== "uncertain"}
    <div class="flex flex-wrap items-center gap-3">
      <p role="status">{m.authoring_action_failed()}</p>
      <Button
        variant="neutral"
        size="control"
        loading={pendingLoading}
        disabled={blocksRefresh()}
        onclick={() =>
          void cache.invalidateQueries(exactPending, { cancelRefetch: false })}
        >{m.auth_retry()}</Button
      >
    </div>
  {/if}
  {#if pending?.invitations.length}
    <ul aria-label={m.org_pending()} class="grid gap-3">
      {#each pending.invitations as invitation (invitation.invitationSlugId)}
        <li class="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div class="grid min-w-0 gap-1">
            <p class="wrap-anywhere"><bdi>{invitation.email}</bdi></p>
            <p class="text-sm">{roleLabel[invitation.role]()}</p>
            <p class="text-sm text-ink-light">
              {m.org_invitation_expires()}
              <time datetime={invitation.expiresAt}>
                {formatExactTime({
                  timestamp: Date.parse(invitation.expiresAt),
                  locale,
                })}
              </time>
            </p>
          </div>
          <Button
            variant="danger"
            size="control"
            disabled={attempt !== undefined}
            aria-label={`${m.org_revoke()} · ${invitation.email}`}
            onclick={() => {
              cancelEmailCheck();
              decision = {
                kind: "revoke",
                invitationSlugId: invitation.invitationSlugId,
              };
            }}>{m.org_revoke()}</Button
          >
        </li>
      {/each}
    </ul>
  {:else if pending}
    <p>{m.org_no_pending()}</p>
  {:else if !pendingFailed}
    <Skeleton class="h-10 w-full rounded-xl" />
  {/if}
</Panel>

{#if decision && confirmation}
  {@const variant = decision.kind === "role" ? "solid" : "danger"}
  <Dialog
    bind:open={
      () => true,
      (open) => {
        if (!open) decision = undefined;
      }
    }
    {dir}
    title={confirmation.title}
    description={confirmation.detail}
    closeLabel={m.workspace_dialog_close()}
  >
    {#snippet footer()}
      <Button variant="neutral" onclick={() => (decision = undefined)}
        >{m.project_create_cancel()}</Button
      >
      <Button {variant} onclick={confirm}>{confirmation.title}</Button>
    {/snippet}
  </Dialog>
{/if}
