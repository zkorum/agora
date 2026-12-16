<script lang="ts">
  import { untrack } from "svelte";

  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import type { PostApiV1ProjectParticipantPageFetchResponse } from "#lib/api/generated/types.gen.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { snapshot } from "$app/navigation";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { projectHttpsUrlSchema } from "$logic/agora/project-fields.js";
  import OrganizationSummaryButton from "$ui/agora/organization-summary-button.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import AbuseMenu from "./abuse-menu.svelte";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";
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
  }: {
    source:
      | "public-header"
      | "preview"
      | {
          layout: "grid" | "list";
          organizationSlug?: string;
          publicCredits?: boolean;
        };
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
        websiteUrl: credit.organizationHandle ? undefined : credit.websiteUrl,
      })) ??
      [],
  );
  const compact = $derived(
    typeof source === "object" && source.layout === "list",
  );
  // Don't mount a portal for every card. `false` keeps the sheet alive during exit.
  let open = $state<boolean>();
  // Only the single participant header owns a snapshot, not each list card.
  if (untrack(() => source === "public-header")) {
    snapshot({
      id: "participant-header-credits",
      capture: () => open === true,
      restore: (saved: boolean) => (open = saved || undefined),
      reset: () => (open = undefined),
    });
  }
  const first = $derived(credits.at(0));
  const roles = $derived(projectAttributionRoleLabels());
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
                {@const href =
                  (source === "public-header" ||
                    (typeof source === "object" && source.publicCredits)) &&
                  credit.organizationHandle
                    ? exploreOrganizationHref(credit.organizationHandle)
                    : undefined}
                {@const website = projectHttpsUrlSchema.safeParse(
                  credit.websiteUrl,
                )}
                <li
                  class={[
                    "flex min-w-0 gap-3",
                    credit.description || website.success
                      ? "items-start"
                      : "items-center",
                  ]}
                >
                  <ParticipantCreditMark {credit} />
                  <div class="min-w-0 wrap-anywhere">
                    {#if credit.organizationHandle && credit.organizationSlugId}
                      <div class="float-end">
                        <AbuseMenu
                          target={{
                            kind: "organization",
                            organizationHandle: credit.organizationHandle,
                            organizationSlugId: credit.organizationSlugId,
                            field: "other",
                          }}
                          displayedText={credit.name}
                        />
                      </div>
                    {/if}
                    {#if href}
                      <Button
                        variant="unstyled"
                        class="
                          inline-flex min-h-11 min-w-11 items-center text-start
                          font-semibold text-primary-base underline
                        "
                        {href}
                        onclick={() => (open = false)}
                        ><bdi>{credit.name}</bdi></Button
                      >
                    {:else}
                      <p dir="auto" class="font-semibold">{credit.name}</p>
                    {/if}
                    {#if credit.description}
                      <p
                        dir="auto"
                        class="mt-1 text-sm whitespace-pre-line text-ink-light"
                        >{credit.description}</p
                      >
                    {/if}
                    {#if website.success}
                      <Button
                        variant="unstyled"
                        class="
                          inline-flex min-h-11 items-center text-start text-sm
                          text-primary-base underline
                        "
                        href={website.data}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={m.project_credits_visit_website({
                          name: credit.name,
                        })}>{m.project_create_credit_website()}</Button
                      >
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          </div>
        {/each}
        {#if contact}
          <ParticipantProjectContact {contact} />
        {/if}
      </div>
    </Dialog>
  {/if}
{/if}
