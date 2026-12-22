<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    type OrganizationInvitationReview,
    organizationInvitationReviewOptions,
    organizationInvitationViews,
    removeReceivedInvitation,
    respondToOrganizationInvitation,
  } from "#lib/api/organization-invitation-review.js";
  import { organizationMembershipsKey } from "#lib/api/organization-management-cache.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { formatExactTime } from "$logic/shared/relative-time.js";
  import Button from "$ui/shared/button.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    membershipHref,
    organizationsHref,
    roleLabel,
  } from "./organization-links.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let { invitationReference }: { invitationReference: string } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const query = createQuery(() =>
    organizationInvitationReviewOptions({
      session,
      invitationReference,
      locale: getDisplayLocale(),
    }),
  );
  const offer = $derived(
    session.userId && (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );

  type Decision = "accept" | "decline";
  let working = $state<Decision>();
  let declined = $state(false);
  let acceptanceConflict = $state(false);
  let checking = $state(false);
  let failed = $state(false);
  const statusId = $props.id();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });

  const active = (userId: string) => mounted && session.userId === userId;
  const unconfirmed = $derived(
    checking && (offer === undefined || offer.status === "pending"),
  );

  async function focusOutcome(userId: string) {
    await tick();
    if (!active(userId)) return;
    const feedback = document.getElementById(`${statusId}-feedback`);
    (feedback ?? document.getElementById(statusId))?.focus();
  }

  async function checkOutcome() {
    const userId = session.userId;
    if (!userId) return;
    const result = await query.refetch();
    if (!active(userId)) return;
    if (result.isSuccess && result.data.status !== "pending") checking = false;
    if (!working) await focusOutcome(userId);
  }

  function recheckAtExpiry(expiresAt: string) {
    return () => {
      const timer = window.setTimeout(
        () => void query.refetch(),
        Math.max(0, Date.parse(expiresAt) - Date.now()),
      );
      return () => {
        window.clearTimeout(timer);
      };
    };
  }

  async function decide(decision: Decision) {
    const { client, userId } = session;
    if (
      !client ||
      !userId ||
      working ||
      (decision === "accept" && acceptanceConflict) ||
      unconfirmed ||
      offer?.status !== "pending"
    )
      return;
    const { invitationSlugId } = offer;
    working = decision;
    failed = false;
    const reviews = organizationInvitationViews({
      cache,
      userId,
      invitationReference,
      invitationSlugId,
    });
    const clearReview = () => {
      removeReceivedInvitation({ cache, userId, invitationSlugId });
      cache.removeQueries({ ...reviews, type: "inactive" });
      cache.setQueriesData<OrganizationInvitationReview>(reviews, {
        status: "unavailable",
      });
    };
    try {
      const status = await respondToOrganizationInvitation({
        client,
        body: { invitationSlugId, decision },
      });
      // Back can unmount this review before a confirmed decision arrives.
      // Reconcile the original account's cached lists even in that case.
      if (session.userId !== userId) return;
      await cache.cancelQueries(reviews);
      if (session.userId !== userId) return;
      if (status === "declined") {
        clearReview();
        if (mounted) declined = true;
      } else {
        removeReceivedInvitation({ cache, userId, invitationSlugId });
        void cache.invalidateQueries({
          queryKey: organizationMembershipsKey(userId),
        });
        // The receipt supplies the membership destination. Drop pending
        // details first so a failed receipt read cannot revive a decision.
        await cache.resetQueries(reviews);
      }
    } catch (error) {
      if (!active(userId)) return;
      session.reportSessionError(error);
      if (isUncertainWrite(error)) {
        checking = true;
        await cache.cancelQueries(reviews);
        if (active(userId)) await checkOutcome();
      } else if (decision === "accept" && hasHttpStatus(error, 409)) {
        acceptanceConflict = true;
        void cache.invalidateQueries({
          queryKey: organizationMembershipsKey(userId),
        });
        await cache.invalidateQueries(reviews);
      } else if (hasHttpStatus(error, [401, 403, 404])) {
        await cache.cancelQueries(reviews);
        if (!active(userId)) return;
        clearReview();
      } else {
        failed = true;
      }
    } finally {
      working = undefined;
    }
    await focusOutcome(userId);
  }
</script>

<svelte:head><title>{m.org_review()} · Agora</title></svelte:head>

<div
  class="
    mx-auto grid w-full max-w-3xl justify-items-start gap-5 p-4
    md:p-10
  "
>
  <WorkspacePageHeading title={m.org_review()} />
  {#if declined}
    <p id={statusId} tabindex="-1" role="status">{m.org_declined()}</p>
  {:else if offer?.status === "pending"}
    <div
      id={statusId}
      tabindex="-1"
      class="w-full"
      {@attach recheckAtExpiry(offer.expiresAt)}
    >
      <Panel title={offer.organizationName}>
        <div class="grid justify-items-start gap-4">
          <p class="wrap-anywhere">
            {m.org_invited_role({ role: roleLabel[offer.role]() })} ·
            <bdi>{offer.email}</bdi>
          </p>
          <dl class="flex flex-wrap gap-x-1.5 text-sm text-ink-light">
            <dt class="font-medium">{m.org_invitation_expires()}</dt>
            <dd>
              <time datetime={offer.expiresAt}>
                {formatExactTime({
                  timestamp: Date.parse(offer.expiresAt),
                  locale: getLocale(),
                })}
              </time>
            </dd>
          </dl>
          {#if acceptanceConflict}
            <p role="alert">{m.org_invitation_unavailable()}</p>
          {:else}
            <p>{m.org_accept_notice()}</p>
          {/if}
          <div class="flex flex-wrap gap-3">
            {#if acceptanceConflict}
              <Button variant="neutral" href={organizationsHref()}>
                {m.org_memberships()}
              </Button>
            {:else}
              <Button
                variant="solid"
                disabled={!!working || unconfirmed}
                loading={working === "accept"}
                onclick={() => void decide("accept")}
              >
                {m.org_accept()}
              </Button>
            {/if}
            <Button
              variant="neutral"
              disabled={!!working || unconfirmed}
              loading={working === "decline"}
              onclick={() => void decide("decline")}
            >
              {m.org_decline()}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  {:else if offer?.status === "accepted"}
    <p id={statusId} tabindex="-1" role="status">{m.org_accepted()}</p>
    <Button variant="neutral" href={membershipHref(offer.organizationSlugId)}>
      {m.org_view()}
    </Button>
  {:else if offer?.status === "unavailable"}
    <p id={statusId} tabindex="-1" role="status"
      >{m.org_invitation_unavailable()}</p
    >
  {:else if !query.isError}
    <Skeleton class="h-28 w-full rounded-xl" />
  {/if}

  {#if !declined && ((unconfirmed && !working) || query.isError)}
    <p id={`${statusId}-feedback`} tabindex="-1" role="status"
      >{unconfirmed ? m.org_write_uncertain() : m.authoring_action_failed()}</p
    >
    <Button
      variant="neutral"
      loading={query.isFetching}
      disabled={!!working}
      onclick={() => void checkOutcome()}
    >
      {unconfirmed ? m.org_check_again() : m.auth_retry()}
    </Button>
  {:else if failed}
    <p id={`${statusId}-feedback`} tabindex="-1" role="alert">
      {m.authoring_action_failed()}
    </p>
  {/if}
</div>
