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
    decideProjectOwnership,
    ownershipOrganizationLabel,
    projectOwnershipKey,
    reviewProjectOwnershipOptions,
    visibleOwnershipData,
  } from "#lib/api/project-ownership.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { projectOwnershipReviewRequest } from "../../../../../shared/src/types/project-ownership.js";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import OrganizationInvitationDates from "./organization-invitation-dates.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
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
  function recheckAtExpiry(expiresAt: string) {
    return () => {
      // Let Fastify decide expiry even when the device clock is ahead.
      const timer = window.setTimeout(
        () => void query.refetch(),
        Math.max(0, Date.parse(expiresAt) - Date.now()),
      );
      return () => {
        window.clearTimeout(timer);
      };
    };
  }
  let working = $state<"accept" | "decline">();
  let unconfirmed = $state(false);
  let failed = $state(false);
  const needsCheck = $derived(
    unconfirmed && (!offer || offer.status === "pending"),
  );

  async function focusRead(userId: string) {
    await tick();
    if (active(userId)) document.getElementById(id)?.focus();
  }

  async function checkOutcome() {
    const userId = session.userId;
    if (!userId || !active(userId)) return;
    const result = await query.refetch();
    if (!active(userId)) return;
    if (result.isSuccess && result.data.status !== "pending") {
      unconfirmed = false;
      failed = false;
      if (result.data.status === "accepted") refreshPublicProjectCredits(cache);
      if (
        result.data.status === "accepted" ||
        result.data.status === "declined"
      ) {
        void cache.invalidateQueries({
          queryKey: [projectManagementListKey, userId],
        });
        void cache.invalidateQueries({
          queryKey: [projectOwnershipKey, userId, "incoming"],
        });
      }
    }
    if (result.isSuccess && !needsCheck) await focusRead(userId);
  }

  async function decide(decision: "accept" | "decline") {
    const { client, userId } = session;
    if (
      !client ||
      !userId ||
      !active(userId) ||
      working ||
      unconfirmed ||
      offer?.status !== "pending"
    )
      return;
    const reference = offer.invitationSlugId;
    working = decision;
    failed = false;
    try {
      await decideProjectOwnership({
        client,
        body: { decision, invitationSlugId: reference },
      });
      if (!active(userId)) return;
      unconfirmed = true;
      await checkOutcome();
    } catch (error) {
      if (!active(userId)) return;
      session.reportSessionError(error);
      if (hasHttpStatus(error, 403) || hasHttpStatus(error, 404)) {
        const reviews = {
          queryKey: [projectOwnershipKey, userId, "review"],
          predicate: (entry: { queryKey: readonly unknown[] }) =>
            entry.queryKey[3] === invitationSlugId ||
            entry.queryKey[3] === reference,
        };
        await cache.cancelQueries(reviews);
        if (!active(userId)) return;
        cache.setQueriesData(reviews, () => ({ status: "unavailable" }));
        void cache.invalidateQueries({
          queryKey: [projectOwnershipKey, userId, "incoming"],
        });
        await focusRead(userId);
      } else if (isUncertainWrite(error)) {
        unconfirmed = true;
        await checkOutcome();
      } else failed = true;
    } finally {
      working = undefined;
    }
  }
</script>

<svelte:head><title>{m.project_ownership_review()} · Agora</title></svelte:head>

<div
  class="
    mx-auto grid w-full max-w-3xl justify-items-start gap-5 p-4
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
          <div class="grid justify-items-start gap-4">
            <p
              >{m.project_ownership_invitation_summary({
                sender: ownershipOrganizationLabel(offer.sender),
                recipient: ownershipOrganizationLabel(offer.recipient),
              })}</p
            >
            <OrganizationInvitationDates
              createdAt={Date.parse(offer.createdAt)}
              expiresAt={Date.parse(offer.expiresAt)}
            />
            <p>{m.project_ownership_equal_rights()}</p>
            <p>{m.project_ownership_no_side_effects()}</p>
            <div class="flex flex-wrap gap-3">
              <Button
                variant="solid"
                disabled={!!working || unconfirmed}
                loading={working === "accept"}
                onclick={() => void decide("accept")}
                >{m.project_ownership_accept()}</Button
              >
              <Button
                variant="neutral"
                disabled={!!working || unconfirmed}
                loading={working === "decline"}
                onclick={() => void decide("decline")}
                >{m.project_ownership_decline()}</Button
              >
            </div>
          </div>
        </Panel>
      </div>
    {:else if offer?.status === "accepted"}
      <p {id} tabindex="-1" role="status">{m.project_ownership_accepted()}</p>
      <Button
        variant="neutral"
        href={managementProjectSlugHref(offer.projectSlugId)}
        >{m.project_ownership_open_project()}</Button
      >
    {:else if offer?.status === "declined"}
      <p {id} tabindex="-1" role="status">{m.project_ownership_declined()}</p>
    {:else if offer?.status === "unavailable" || !valid}
      <p {id} tabindex="-1" role="status">{m.project_ownership_unavailable()}</p
      >
    {:else if !query.isError}
      <Skeleton class="h-28 w-full rounded-xl" />
    {/if}
    {#if (needsCheck && !working) || query.isError}
      <p role="status"
        >{needsCheck
          ? m.project_ownership_unconfirmed()
          : m.authoring_action_failed()}</p
      >
      <Button
        variant="neutral"
        loading={query.isFetching}
        disabled={!!working}
        onclick={() => void checkOutcome()}>{m.auth_retry()}</Button
      >
    {:else if failed && offer?.status === "pending"}
      <p role="alert">{m.project_ownership_action_failed()}</p>
    {/if}
  {/if}
</div>
