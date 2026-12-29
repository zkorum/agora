<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";

  import {
    projectOwnershipOptions,
    visibleOwnershipData,
  } from "#lib/api/project-ownership.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import OrganizationSummaryButton from "$ui/agora/organization-summary-button.svelte";
  import type ReadRetry from "$ui/shared/read-retry.svelte";

  import type { ProjectAttributionEditState } from "../../../../../shared/src/types/project-attributions.js";
  import OrganizationLogo from "./organization-logo.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectOrganizationSummaryRow from "./project-organization-summary-row.svelte";
  import { projectAttributionRoleLabels } from "./project-presentation.js";

  let {
    projectSlugId,
    userId,
    attributions,
    action,
  }: {
    projectSlugId: string;
    userId: string;
    attributions: ProjectAttributionEditState["attributions"] | undefined;
    action:
      | {
          openSettings: (event: MouseEvent) => Promise<void>;
          loading: boolean;
          retry: ComponentProps<typeof ReadRetry> | undefined;
        }
      | { id: string; disabled: boolean; open: () => void };
  } = $props();

  const session = getProjectManagementSession();
  const active = $derived(session.userId === userId);
  const confirmed = $derived(active ? attributions : undefined);
  const ownership = createQuery(() => ({
    ...projectOwnershipOptions({
      session,
      locale: getDisplayLocale(),
      projectSlugId,
    }),
    enabled: "openSettings" in action && active && !!session.client,
    staleTime: 30_000,
  }));
  const saved = $derived(
    active ? visibleOwnershipData({ query: ownership, userId }) : undefined,
  );
  const owners = $derived(saved?.owners);
  const owner = $derived(owners?.at(0));
  const canManageOwners = $derived(
    saved?.owners.some((org) =>
      saved.senderSlugIds.includes(org.organizationSlugId),
    ) ?? false,
  );
  const count = $derived(
    confirmed?.length === 0 ? owners?.length : confirmed?.length,
  );
  const marks = $derived.by(() => {
    if (!confirmed) return [];
    if (!confirmed.length)
      return (owners ?? []).slice(0, 3).map((owner) => ({
        id: owner.organizationSlugId,
        name: owner.name,
        image: owner.imageUrl,
      }));
    const roles = projectAttributionRoleLabels();
    return confirmed.slice(0, 3).map((credit) => ({
      id: credit.attributionSlugId,
      name: credit.displayName,
      role: roles[credit.role],
      image:
        credit.source === "external"
          ? credit.imageUrl
          : owners?.find(
              (org) => org.organizationSlugId === credit.organizationSlugId,
            )?.imageUrl,
    }));
  });
  const first = $derived(marks.at(0));
  const publicCredits = $derived(
    confirmed?.length === 0
      ? m.project_summary_default_credits()
      : first && count
        ? { ...first, count }
        : undefined,
  );
</script>

{#if "openSettings" in action}
  <div class="@container grid w-full min-w-0 grid-cols-1">
    <ProjectOrganizationSummaryRow
      {projectSlugId}
      target="ownership"
      openSettings={action.openSettings}
      canEdit={canManageOwners}
      loading={ownership.isPending}
      retry={showReadRetry(ownership)
        ? {
            message: m.project_create_options_error(),
            loading: ownership.isFetching,
            retry: () => void ownership.refetch(),
          }
        : undefined}
      value={owner && owners
        ? { name: owner.name, image: owner.imageUrl, count: owners.length }
        : undefined}
    />
    <ProjectOrganizationSummaryRow
      {projectSlugId}
      target="credits"
      openSettings={action.openSettings}
      canEdit={!!confirmed}
      loading={action.loading}
      retry={action.retry}
      value={publicCredits}
    />
  </div>
{:else}
  <OrganizationSummaryButton
    name={first?.name}
    additionalCount={count ? count - 1 : 0}
    label={m.project_workspace_edit_public_credits()}
    {action}
  >
    {#each marks as credit (credit.id)}
      <OrganizationLogo
        name={credit.name}
        image={credit.image}
        size="summary"
      />
    {/each}
  </OrganizationSummaryButton>
{/if}
