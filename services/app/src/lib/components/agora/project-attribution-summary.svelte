<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import {
    projectOwnershipOptions,
    visibleOwnershipData,
  } from "#lib/api/project-ownership.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  import type { ProjectAttributionEditState } from "../../../../../shared/src/types/project-attributions.js";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { projectSettingsHash } from "./project-settings-target.js";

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
      | { openSettings: (event: MouseEvent) => Promise<void> }
      | { id: string; disabled: boolean; open: () => void };
  } = $props();

  const summaryId = $props.id();
  const hash = projectSettingsHash("credits");
  const overview = $derived("openSettings" in action);
  const label = $derived(
    overview
      ? m.project_summary_edit({ field: m.project_create_credits() })
      : m.project_workspace_edit_public_credits(),
  );
  const session = getProjectManagementSession();
  const confirmed = $derived(
    session.userId === userId ? attributions : undefined,
  );
  const explicitMarks = $derived(confirmed?.slice(0, 3));
  const ownership = createQuery(() => ({
    ...projectOwnershipOptions({
      session,
      locale: getDisplayLocale(),
      projectSlugId,
    }),
    enabled:
      overview &&
      !!session.client &&
      !!explicitMarks &&
      (!explicitMarks.length ||
        explicitMarks.some((credit) => credit.source === "organization")),
    staleTime: 30_000,
  }));
  const owners = $derived(
    visibleOwnershipData({ query: ownership, userId: session.userId })?.owners,
  );
  const count = $derived(
    confirmed?.length === 0 ? owners?.length : confirmed?.length,
  );
  const marks = $derived.by(() => {
    if (!explicitMarks) return [];
    if (!explicitMarks.length)
      return (owners ?? []).slice(0, 3).map((owner) => ({
        id: owner.organizationSlugId,
        name: owner.name,
        image: owner.imageUrl,
      }));
    return explicitMarks.map((credit) => ({
      id: credit.attributionSlugId,
      name: credit.displayName,
      image:
        credit.source === "external"
          ? credit.imageUrl
          : owners?.find(
              (org) => org.organizationSlugId === credit.organizationSlugId,
            )?.imageUrl,
    }));
  });
  const first = $derived(marks.at(0));
</script>

<Button
  variant="neutral"
  size="control"
  class="w-fit max-w-full min-w-0 justify-self-start text-start"
  trailingIcon="icon-[lucide--pencil] size-4 shrink-0 text-ink-light"
  aria-label={label}
  aria-describedby={first ? summaryId : undefined}
  aria-haspopup="dialog"
  {..."openSettings" in action
    ? {
        href: `${managementProjectSlugHref(projectSlugId, "settings")}${hash}`,
        "data-project-settings-opener": hash,
        title: label,
        onclick: action.openSettings,
      }
    : {
        id: action.id,
        "data-project-credits": "",
        disabled: action.disabled,
        onclick: action.open,
      }}
>
  {#if first && count}
    <span class="flex shrink-0 -space-x-2">
      {#each marks as credit (credit.id)}
        <ParticipantCreditMark {credit} size="compact" />
      {/each}
    </span>
    <span id={summaryId} class="flex min-w-0 items-center gap-1 text-ink-light">
      <bdi class="truncate">{first.name}</bdi>
      {#if count > 1}
        <bdi dir="ltr" class="shrink-0 whitespace-nowrap"
          >+{formatExactAmount(count - 1)}</bdi
        >
      {/if}
    </span>
  {:else if overview && count === 0 && ownership.isSuccess}
    {m.project_create_add_credit()}
  {:else}
    {m.project_workspace_edit_public_credits()}
  {/if}
</Button>
