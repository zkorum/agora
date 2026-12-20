<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { organizationMembershipStatusQueryOptions } from "#lib/api/organization-roster.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import ErrorState from "$ui/shared/error-state.svelte";

  import { organizationsHref } from "./organization-links.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    organizationSlugId,
    rechecking,
    mode = "check-membership",
  }: {
    organizationSlugId: string;
    rechecking: boolean;
    mode?: "check-membership" | "check-admin" | "admin-required";
  } = $props();
  const session = getProjectManagementSession();
  const membership = createQuery(() =>
    organizationMembershipStatusQueryOptions({
      client:
        rechecking || mode === "admin-required" ? undefined : session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      organizationSlugId,
    }),
  );
  const confirmedTitle = $derived.by(() => {
    if (mode === "admin-required") return m.org_admin_required();
    const result = membership.data;
    if (result?.status === "organization_deleted") return m.org_deleted();
    if (result?.status === "membership_ended") return m.org_membership_ended();
    if (
      mode === "check-admin" &&
      result?.status === "active" &&
      result.role !== "admin"
    )
      return m.org_admin_required();
    return undefined;
  });
  const failed = $derived(
    mode !== "admin-required" && showReadRetry(membership),
  );

  function retry() {
    if (rechecking) return;
    void membership.refetch({ cancelRefetch: false });
  }
</script>

<div role="status">
  <ErrorState
    missing
    title={confirmedTitle ?? m.management_unavailable_title()}
    description={confirmedTitle || membership.isPending
      ? undefined
      : m.org_unavailable()}
    href={organizationsHref()}
    label={m.org_mine()}
    retry={failed ? retry : undefined}
    loading={rechecking || membership.isFetching}
  />
</div>
