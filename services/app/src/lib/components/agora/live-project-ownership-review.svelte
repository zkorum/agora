<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { refreshPublicProjectCredits } from "#lib/api/project-attributions.js";
  import { projectManagementListKey } from "#lib/api/project-management-cache.js";
  import {
    confirmsOwnershipDecision,
    decideProjectOwnership,
    type ProjectOwnershipDecision,
    retireOwnershipInvitation,
    reviewProjectOwnershipOptions,
    visibleOwnershipData,
  } from "#lib/api/project-ownership.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { projectOwnershipReviewRequest } from "../../../../../shared/src/types/project-ownership.js";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import OrganizationCreateAction from "./organization-create-action.svelte";
  import OrganizationPicker from "./organization-picker.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectOwnershipInvitationDetails from "./project-ownership-invitation-details.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let { invitationSlugId }: { invitationSlugId: string } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const valid = $derived(
    projectOwnershipReviewRequest.safeParse({ invitationSlugId }).success,
  );
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const active = (userId: string) => mounted && session.userId === userId;
  const id = $props.id();
  const options = $derived(
    reviewProjectOwnershipOptions({
      session,
      locale: getDisplayLocale(),
      invitationSlugId,
      enabled: valid,
    }),
  );
  const query = createQuery(() => options);
  const offer = $derived(
    visibleOwnershipData({ query, userId: session.userId }),
  );
  let selected = $state<string>();
  const organizations = $derived(
    offer?.status === "pending" && offer.recipientKind === "email"
      ? offer.organizations.map((org) => ({
          ...org,
          disabled: org.alreadyOwner,
          disabledReason: org.alreadyOwner
            ? m.project_ownership_already_owner()
            : undefined,
        }))
      : [],
  );
  const targetSlugId = $derived(
    organizations.find(
      (org) => !org.disabled && org.organizationSlugId === selected,
    )?.organizationSlugId,
  );
  const acceptance = $derived.by((): ProjectOwnershipDecision | undefined => {
    if (offer?.status !== "pending") return;
    const target =
      offer.recipientKind === "organization"
        ? offer.recipient.organizationSlugId
        : targetSlugId;
    if (target === undefined) return;
    return {
      invitationSlugId: offer.invitationSlugId,
      decision: "accept",
      recipientKind: offer.recipientKind,
      targetSlugId: target,
    };
  });
  let checkedExpiry: string | undefined;
  function recheckAtExpiry(expiresAt: string) {
    return () => {
      // A fast device clock can fire before Fastify considers the offer expired.
      // Don't immediately recheck the same deadline after a fresh pending read.
      if (checkedExpiry === expiresAt) return;
      const deadline = Date.parse(expiresAt);
      const maxDelay = 2_147_483_647;
      let timer: number;
      function schedule() {
        const delay = deadline - Date.now();
        if (delay > maxDelay) {
          timer = window.setTimeout(schedule, maxDelay);
          return;
        }
        timer = window.setTimeout(
          () => {
            checkedExpiry = expiresAt;
            void query.refetch();
          },
          Math.max(0, delay),
        );
      }
      schedule();
      return () => {
        window.clearTimeout(timer);
      };
    };
  }
  let working = $state<"accept" | "decline" | "retry" | "refresh">();
  // A refetch can remove the picker and its choices before a receipt arrives.
  // Keep the exact submitted target independent of those mutable options.
  let submitted = $state.raw<ProjectOwnershipDecision>();
  let failed = $state(false);
  const needsCheck = $derived(
    submitted !== undefined &&
      offer?.status !== "unavailable" &&
      (!offer || !confirmsOwnershipDecision({ review: offer, submitted })),
  );
  const showRetry = $derived(needsCheck || showReadRetry(query));

  async function refreshOrganizations() {
    const userId = session.userId;
    if (!userId || !active(userId)) return;
    // Creating an organization is independent of accepting on its behalf.
    selected = undefined;
    failed = false;
    working = "refresh";
    try {
      await query.refetch();
    } finally {
      working = undefined;
    }
    await tick();
    if (!active(userId)) return;
    const picker = document.getElementById(`${id}-organization`);
    (picker ?? document.getElementById(id))?.focus();
  }

  async function focusRead(userId: string) {
    await tick();
    if (active(userId)) document.getElementById(id)?.focus();
  }

  async function checkOutcome() {
    const userId = session.userId;
    if (!userId || !active(userId)) return;
    const result = await query.refetch();
    if (!active(userId) || !result.isSuccess) return;
    if (failed && result.data.status === "pending") submitted = undefined;
    if (
      submitted &&
      confirmsOwnershipDecision({ review: result.data, submitted })
    ) {
      failed = false;
      if (result.data.status === "accepted") refreshPublicProjectCredits(cache);
      void cache.invalidateQueries({
        queryKey: [projectManagementListKey, userId],
      });
    }
    if (!needsCheck) await focusRead(userId);
  }

  async function retry() {
    if (working) return;
    working = "retry";
    try {
      await checkOutcome();
    } finally {
      working = undefined;
    }
  }

  async function decide(decision: "accept" | "decline") {
    const { client, userId } = session;
    if (
      !client ||
      !userId ||
      !active(userId) ||
      working ||
      submitted ||
      offer?.status !== "pending"
    )
      return;
    const body: ProjectOwnershipDecision | undefined =
      decision === "accept"
        ? acceptance
        : { decision, invitationSlugId: offer.invitationSlugId };
    if (!body) return;
    submitted = body;
    working = decision;
    failed = false;
    try {
      await decideProjectOwnership({ client, body });
      if (!active(userId)) return;
      await checkOutcome();
    } catch (error) {
      if (!active(userId)) return;
      session.reportSessionError(error);
      const denied = hasHttpStatus(error, [401, 403, 404]);
      if (denied) {
        retireOwnershipInvitation({
          cache,
          userId,
          reference: invitationSlugId,
          invitationSlugId: body.invitationSlugId,
          outcome: { status: "unavailable" },
        });
      }
      if (
        body.decision === "accept" &&
        body.recipientKind === "email" &&
        hasHttpStatus(error, [403, 404, 409])
      ) {
        // Losing access to the chosen organization need not revoke the invitation.
        selected = undefined;
        failed = true;
        await checkOutcome();
      } else if (denied) await focusRead(userId);
      else if (isUncertainWrite(error)) await checkOutcome();
      else {
        submitted = undefined;
        failed = true;
      }
    } finally {
      working = undefined;
    }
  }
</script>

<svelte:head><title>{m.project_ownership_review()} · Agora</title></svelte:head>

<div
  class="
    mx-auto grid w-full max-w-3xl grid-cols-1 justify-items-start gap-5 p-4
    wrap-anywhere
    md:p-10
  "
>
  <WorkspacePageHeading title={m.project_ownership_review()} />
  {#if session.userId}
    {#if offer?.status === "pending"}
      <div
        {id}
        tabindex="-1"
        class="w-full"
        {@attach recheckAtExpiry(offer.expiresAt)}
      >
        <Panel title={offer.projectTitle}>
          <div class="grid grid-cols-1 gap-4">
            <ProjectOwnershipInvitationDetails invitation={offer} />
            {#if offer.recipientKind === "email"}
              <div class="grid grid-cols-1 gap-3">
                {#if organizations.length}
                  <OrganizationPicker
                    id={`${id}-organization`}
                    {organizations}
                    label={m.project_ownership_target_organization()}
                    placeholder={m.project_create_choose_organization()}
                    required
                    disabled={!!working || !!submitted}
                    bind:value={
                      () => targetSlugId ?? "",
                      (next: string) => {
                        selected = next || undefined;
                        failed = false;
                      }
                    }
                  />
                {/if}
                {#if working === "refresh"}
                  <LoadingStatus label={m.project_create_options_loading()} />
                {:else if !showRetry && !organizations.some((org) => !org.disabled)}
                  <p role="status"
                    >{m.project_ownership_no_eligible_organization()}</p
                  >
                {/if}
                <OrganizationCreateAction
                  userId={session.userId}
                  disabled={!!working || !!submitted}
                  oncreated={() => void refreshOrganizations()}
                />
                <p class="text-sm text-ink-light"
                  >{m.project_ownership_create_notice()}</p
                >
              </div>
            {/if}
            <p>{m.project_ownership_no_side_effects()}</p>
            <p>{m.project_ownership_equal_rights()}</p>
            <div class="flex flex-wrap gap-3">
              <Button
                variant="solid"
                size="control"
                class="max-w-full whitespace-normal"
                disabled={!acceptance ||
                  (working !== "accept" && (!!working || !!submitted))}
                loading={working === "accept"}
                onclick={() => void decide("accept")}
                >{m.project_ownership_accept()}</Button
              >
              <Button
                variant="neutral"
                size="control"
                class="max-w-full whitespace-normal"
                disabled={working !== "decline" && (!!working || !!submitted)}
                loading={working === "decline"}
                onclick={() => void decide("decline")}
                >{m.project_ownership_decline()}</Button
              >
            </div>
          </div>
        </Panel>
      </div>
    {:else if offer?.status === "accepted" && !needsCheck}
      <p id={`${id}-accepted`} role="status">{m.project_ownership_accepted()}</p
      >
      <Button
        {id}
        aria-describedby={`${id}-accepted`}
        variant="neutral"
        href={managementProjectSlugHref(offer.projectSlugId)}
        >{m.project_ownership_open_project()}</Button
      >
    {:else if offer?.status === "declined" && !needsCheck}
      <p {id} tabindex="-1" role="status">{m.project_ownership_declined()}</p>
    {:else if offer?.status === "unavailable" || !valid}
      <p {id} tabindex="-1" role="status">{m.project_ownership_unavailable()}</p
      >
    {:else if !showRetry}
      <div
        class="w-full"
        role="progressbar"
        aria-label={m.project_ownership_review()}
      >
        <Skeleton class="h-28 w-full rounded-xl" />
      </div>
    {/if}
    {#if showRetry && (!working || working === "retry")}
      <ReadRetry
        label={needsCheck ? m.project_create_check_again() : m.auth_retry()}
        message={needsCheck
          ? m.project_ownership_unconfirmed()
          : m.authoring_action_failed()}
        loading={working === "retry"}
        {retry}
      />
    {:else if failed && offer?.status === "pending"}
      <p role="alert">{m.project_ownership_action_failed()}</p>
    {/if}
  {/if}
</div>
