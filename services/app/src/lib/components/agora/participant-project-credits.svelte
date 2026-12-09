<script lang="ts">
  import { untrack } from "svelte";

  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto, snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import OrganizationSummaryButton from "$ui/agora/organization-summary-button.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import {
    isSameTabClick,
    organizationOriginFor,
  } from "./organization-navigation.js";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";
  import { projectAttributionRoleLabels } from "./project-presentation.js";

  let {
    credits,
    source,
  }: {
    credits: ParticipantProject["credits"];
    source:
      | "participant-header"
      | "preview"
      | { layout: "grid" | "list"; organizationSlug?: string };
  } = $props();
  const compact = $derived(
    typeof source === "object" && source.layout === "list",
  );
  const workspace = untrack(() => source === "preview")
    ? undefined
    : getWorkspaceProjects().projects;
  // Don't mount a portal for every card. `false` keeps the sheet alive during exit.
  let open = $state<boolean>();
  // Only the single participant header owns a snapshot, not each list card.
  if (untrack(() => source === "participant-header")) {
    snapshot({
      id: "participant-header-credits",
      capture: () => open === true,
      restore: (saved: boolean) => (open = saved || undefined),
      reset: () => (open = undefined),
    });
  }
  function creditHref(slug: string | undefined) {
    if (
      !slug ||
      (typeof source === "object" && source.organizationSlug === slug)
    )
      return;
    if (workspace?.getExploreOrganization(slug))
      return exploreOrganizationHref(slug);
  }
  async function followOrganization({
    event,
    href,
  }: {
    event: MouseEvent;
    href: string;
  }) {
    if (!isSameTabClick(event)) return;
    if (source !== "participant-header") {
      open = false;
      return;
    }
    // Leave the dialog open until Kit captures this entry.
    event.preventDefault();
    try {
      const url = page.shallow?.url ?? page.url;
      await goto(href, {
        state: {
          organizationOrigin: organizationOriginFor({ url, source: "credits" }),
          exploreOrigin: page.state.exploreOrigin,
        },
        persistState: true,
      });
    } catch {
      showStatusToast({
        id: "visit-credit-organization",
        message: m.authoring_action_failed(),
      });
    }
  }
  const first = $derived(credits.at(0));
  const roles = $derived(projectAttributionRoleLabels());
  // Legacy preview credits have no role. Keep them visible without assigning one.
  const groups = $derived(
    (["project_owner", "partner", "sponsor", undefined] as const)
      .map((role) => ({
        role,
        items: credits.filter((credit) => credit.role === role),
      }))
      .filter((group) => group.items.length),
  );
  let opener = $state.raw<HTMLElement | null>(null);
</script>

{#if first}
  <OrganizationSummaryButton
    {compact}
    name={first.name}
    additionalCount={credits.length - 1}
    label={m.project_create_credits()}
    action={{ open: open === true, show: () => (open = true) }}
    bind:ref={opener}
  >
    {#snippet marks()}
      {#if compact}
        <ParticipantCreditMark credit={first} size="compact" />
      {:else}
        <span class="flex shrink-0 -space-x-2">
          {#each credits.slice(0, 3) as credit (credit)}
            <ParticipantCreditMark {credit} />
          {/each}
        </span>
      {/if}
    {/snippet}
  </OrganizationSummaryButton>
  {#if open !== undefined}
    <Dialog
      variant="participant-action"
      bind:open
      title={m.project_create_credits()}
      closeLabel={m.workspace_dialog_close()}
      dir={getTextDirection()}
      rootProps={{
        onOpenChangeComplete(value) {
          if (!value) open = undefined;
        },
      }}
      contentProps={{
        onCloseAutoFocus(event: Event) {
          if (!opener?.isConnected) return;
          event.preventDefault();
          opener.focus({ preventScroll: true });
        },
      }}
    >
      <div class="grid gap-5">
        {#each groups as group (group.role ?? "unspecified")}
          <div class="grid gap-2">
            {#if group.role}<h3 class="text-sm font-semibold text-ink-light"
                >{roles[group.role]}</h3
              >{/if}
            <ul class="grid gap-3">
              {#each group.items as credit (credit)}
                {@const href = creditHref(credit.organizationSlug)}
                <li class="flex min-w-0 items-center gap-3">
                  <ParticipantCreditMark {credit} />
                  <div class="min-w-0 wrap-anywhere">
                    {#if href}
                      <Button
                        variant="unstyled"
                        class="
                          inline-flex min-h-11 min-w-11 items-center text-start
                          font-semibold text-primary-base underline
                        "
                        {href}
                        onclick={(event: MouseEvent) =>
                          followOrganization({ event, href })}
                        ><bdi>{credit.name}</bdi></Button
                      >
                    {:else}
                      <p dir="auto" class="font-semibold">{credit.name}</p>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          </div>
        {/each}
      </div>
    </Dialog>
  {/if}
{/if}
