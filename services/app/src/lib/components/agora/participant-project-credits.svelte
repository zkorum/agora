<script lang="ts">
  import { untrack } from "svelte";

  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import type { PostApiV1ProjectParticipantPageFetchResponse } from "#lib/api/generated/types.gen.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { projectHttpsUrlSchema } from "$logic/agora/project-fields.js";
  import OrganizationSummaryButton from "$ui/agora/organization-summary-button.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import { websiteLinkTarget } from "$ui/shared/link-target.js";
  import NavigationRow from "$ui/shared/navigation-row.svelte";

  import AbuseMenu from "./abuse-menu.svelte";
  import type { ReportSelection, Target } from "./abuse-report.js";
  import AbuseReportDialog from "./abuse-report-dialog.svelte";
  import OrganizationLogo from "./organization-logo.svelte";
  import { isSameTabClick } from "./organization-navigation.js";
  import ParticipantProjectContact from "./participant-project-contact.svelte";
  import { projectAttributionRoleLabels } from "./project-presentation.js";

  type Credit = ParticipantProject["credits"][number] & {
    organizationHandle?: string;
    organizationSlugId?: string;
    description?: string;
    websiteUrl?: string;
  };
  type Project = PostApiV1ProjectParticipantPageFetchResponse["project"];
  let {
    credits: provided,
    attributions,
    contact,
    source,
    reportProject,
  }: {
    source: "public-header" | "public-card" | "preview";
    reportProject?: { projectAddress: string; sourceVersion: string };
  } & (
    | { credits: Credit[]; attributions?: never; contact?: never }
    | {
        credits?: never;
        attributions: Project["attributions"];
        contact: Project["contact"];
      }
  ) = $props();
  const credits = $derived(
    provided ??
      attributions?.map((credit) => ({
        name: credit.displayName,
        initials: credit.initials,
        image: credit.imageUrl,
        role: credit.role,
        organizationHandle: credit.organizationHandle,
        organizationSlugId: credit.organizationSlugId,
        description: credit.organizationHandle ? undefined : credit.description,
        websiteUrl: credit.websiteUrl,
      })) ??
      [],
  );
  function creditActions(credit: Credit): {
    href?: string;
    website?: string;
    report?: Target;
  } {
    if (source === "preview") return {};
    const { organizationHandle, organizationSlugId } = credit;
    if (organizationHandle) {
      return {
        href: exploreOrganizationHref(organizationHandle),
        report: organizationSlugId
          ? {
              kind: "organization",
              organizationHandle,
              organizationSlugId,
              field: "other",
            }
          : undefined,
      };
    }
    const website = projectHttpsUrlSchema.safeParse(credit.websiteUrl).data;
    return {
      website,
      href: website && !websiteLinkTarget(website) ? website : undefined,
      report: reportProject
        ? { kind: "project", ...reportProject, field: "credit" }
        : undefined,
    };
  }
  // Don't mount a portal for every card. `false` keeps the sheet alive during exit.
  let open = $state<boolean>();
  let selection = $state.raw<ReportSelection>();
  let sheet = $state.raw<HTMLElement | null>(null);
  let confirmation = $state.raw<{ url: URL; trigger: HTMLElement }>();
  let confirming = $derived(confirmation !== undefined);

  function navigate(event: MouseEvent) {
    if (isSameTabClick(event)) open = false;
  }

  function confirmWebsite(href: string) {
    return (event: MouseEvent) => {
      const trigger = event.currentTarget;
      if (trigger instanceof HTMLElement)
        confirmation = { url: new URL(href), trigger };
    };
  }

  function reopenWebsite(saved: NonNullable<typeof confirmation>) {
    return () => {
      if (saved.trigger.isConnected && sheet?.contains(saved.trigger))
        confirmation = saved;
    };
  }

  function returnToCredits(event: Event) {
    const trigger = confirmation?.trigger;
    confirmation = undefined;
    const control = trigger?.isConnected
      ? trigger
      : sheet?.querySelector<HTMLButtonElement>("button:enabled");
    if (control) {
      event.preventDefault();
      control.focus({ preventScroll: true });
    }
  }

  function resetSheet() {
    selection = undefined;
    confirmation = undefined;
    open = undefined;
  }
  // Only the single participant header owns a snapshot, not each list card.
  if (untrack(() => source === "public-header")) {
    snapshot({
      id: "participant-header-credits",
      capture: () => open === true,
      restore: (saved: boolean) => {
        if (saved) open = true;
        else resetSheet();
      },
      reset: () => {
        if (page.shallow) return;
        resetSheet();
      },
    });
  }
  const first = $derived(credits.at(0));
  const roles = $derived(projectAttributionRoleLabels());
  const rows = $derived.by(() => {
    // Public external credits have no stable ID and may share a name and URL.
    const occurrences: Record<string, number> = {};
    return credits.map((credit) => {
      const identity = JSON.stringify([
        credit.role,
        credit.organizationSlugId ??
          credit.organizationHandle ?? [credit.name, credit.websiteUrl],
      ]);
      const occurrence = occurrences[identity] ?? 0;
      occurrences[identity] = occurrence + 1;
      return { credit, key: `${identity}:${occurrence}` };
    });
  });
  const groups = $derived(
    (["project_owner", "partner", "sponsor", undefined] as const)
      .map((role) => ({
        role,
        items: rows.filter(({ credit }) => credit.role === role),
      }))
      .filter((group) => group.items.length),
  );
  let opener = $state.raw<HTMLElement | null>(null);
</script>

{#snippet identity(credit: Credit)}
  <span
    class="
      flex min-w-0 flex-1 items-center gap-2 py-1
      sm:gap-3
      @max-3xs:flex-col @max-3xs:items-start
    "
  >
    <span
      class="
        flex w-12 max-w-full shrink-0 justify-center
        group-has-[li_img]/credits:w-28
        @max-3xs:justify-start
      "
    >
      <OrganizationLogo
        name={credit.name}
        image={credit.image}
        initials={credit.initials}
        size="detail"
      />
    </span>
    <span
      class="
        min-w-0 flex-1 text-start text-sm font-semibold wrap-anywhere
        text-ink-dark
      "
    >
      <bdi>{credit.name}</bdi>
    </span>
  </span>
{/snippet}

{#if first}
  <OrganizationSummaryButton
    name={first.name}
    additionalCount={credits.length - 1}
    label={m.project_create_credits()}
    action={{ expanded: open === true, open: () => (open = true) }}
    bind:ref={opener}
  >
    {#each credits.slice(0, 3) as credit (credit)}
      <OrganizationLogo
        name={credit.name}
        image={credit.image}
        initials={credit.initials}
        size="summary"
      />
    {/each}
  </OrganizationSummaryButton>
  {#if open !== undefined}
    <Dialog
      variant="participant-action"
      bind:open
      bind:contentRef={sheet}
      title={m.project_create_credits()}
      closeLabel={m.workspace_dialog_close()}
      dir={getTextDirection()}
      rootProps={{
        onOpenChangeComplete(value) {
          if (!value) resetSheet();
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
      <div class="group/credits @container grid min-w-0 grid-cols-1 gap-5">
        {#each groups as group (group.role ?? "unspecified")}
          <div class="grid gap-2">
            {#if group.role}<h3
                class="text-sm font-semibold wrap-anywhere text-ink-light"
                >{roles[group.role]}</h3
              >{/if}
            <ul class="grid gap-2">
              {#each group.items as { credit, key } (key)}
                {@const { href, website, report } = creditActions(credit)}
                <li class="grid min-w-0 grid-cols-1 gap-1">
                  <div class="flex min-w-0 flex-wrap items-center justify-end">
                    <div
                      class="
                        min-w-0 flex-1
                        @max-3xs:basis-full
                      "
                    >
                      {#if href}
                        <NavigationRow {href} onclick={navigate}>
                          {@render identity(credit)}
                        </NavigationRow>
                      {:else}
                        {@render identity(credit)}
                      {/if}
                    </div>
                    {#if website && !href}
                      {@const label = m.project_credits_visit_website({
                        name: credit.name,
                      })}
                      <Button
                        variant="quiet"
                        size="icon"
                        class="size-11"
                        title={label}
                        aria-label={label}
                        onclick={confirmWebsite(website)}
                      >
                        <span
                          class="
                            icon-[lucide--external-link] size-4.5 text-ink-light
                          "
                          aria-hidden="true"
                        ></span>
                      </Button>
                    {/if}
                    {#if report}
                      <AbuseMenu
                        target={report}
                        displayedText={website
                          ? `${credit.name}\n${website}`
                          : credit.name}
                        onreport={(selected: ReportSelection) => {
                          selection = selected;
                        }}
                      />
                    {/if}
                  </div>
                  {#if credit.description}
                    <p
                      dir="auto"
                      class="
                        text-sm wrap-anywhere whitespace-pre-line text-ink-light
                      "
                    >
                      {credit.description}
                    </p>
                  {/if}
                </li>
              {/each}
            </ul>
          </div>
        {/each}
        {#if contact}
          <ParticipantProjectContact
            {contact}
            {confirmWebsite}
            onnavigate={navigate}
          />
        {/if}
      </div>
      {#if selection}
        <AbuseReportDialog
          {...selection}
          onclose={() => (selection = undefined)}
        />
      {:else if confirmation}
        {@const { url } = confirmation}
        <Dialog
          internal
          reopen={reopenWebsite(confirmation)}
          bind:open={confirming}
          title={m.project_credits_external_title()}
          description={m.project_credits_external_hint()}
          dir={getTextDirection()}
          contentProps={{ onCloseAutoFocus: returnToCredits }}
        >
          <p
            class="
              max-w-full min-w-0 text-base font-semibold wrap-anywhere
              text-ink-dark
            "
          >
            <bdi dir="ltr">{url.host}</bdi>
          </p>
          <!-- Let the actions scroll with the destination at large text sizes. -->
          <div
            class="
              mt-4 flex flex-wrap justify-end gap-2 border-t border-sky-lighter
              pt-3
            "
          >
            <Button
              variant="neutral"
              size="control"
              class="
                max-w-full min-w-0
                max-md:min-h-11
              "
              onclick={() => (confirming = false)}
            >
              <span class="min-w-0 wrap-anywhere whitespace-normal">
                {m.project_create_cancel()}
              </span>
            </Button>
            <Button
              variant="solid"
              size="control"
              class="
                max-w-full min-w-0
                max-md:min-h-11
              "
              href={url.href}
              target="_blank"
              rel="noopener noreferrer"
              trailingIcon="icon-[lucide--external-link] size-4 shrink-0"
              onclick={() => (confirming = false)}
            >
              <span class="min-w-0 wrap-anywhere whitespace-normal">
                {m.project_credits_external_open()}
              </span>
            </Button>
          </div>
        </Dialog>
      {/if}
    </Dialog>
  {/if}
{/if}
