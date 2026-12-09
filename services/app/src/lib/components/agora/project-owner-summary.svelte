<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import ContentAvatar from "$ui/agora/content-avatar.svelte";
  import OrganizationIdentity from "$ui/agora/organization-identity.svelte";
  import OrganizationSummaryButton from "$ui/agora/organization-summary-button.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import type { ProjectOwnerChoice } from "./project-owner-presentation.svelte.js";

  let {
    owners,
  }: {
    owners: readonly ProjectOwnerChoice[];
  } = $props();
  const first = $derived(owners.at(0));
  let open = $state<boolean>();
  let opener = $state.raw<HTMLElement | null>(null);
</script>

{#snippet mark(owner: ProjectOwnerChoice, compact: boolean)}
  {#if owner.personalOwnerUsername}
    <ContentAvatar
      seed={owner.personalOwnerUsername}
      size={compact ? "size-5" : "size-8"}
    />
  {:else}
    <OrganizationIdentity
      organization={owner.organization}
      logoFile={owner.logoFile}
      {compact}
      markOnly
    />
  {/if}
{/snippet}

{#if first && owners.length === 1 && !first.href}
  <span class="inline-flex min-w-0 items-center gap-1.5 text-sm text-ink-light">
    {@render mark(first, true)}
    <bdi class="min-w-0 wrap-anywhere">{first.organization.name}</bdi>
  </span>
{:else if first}
  <OrganizationSummaryButton
    compact
    name={first.organization.name}
    additionalCount={owners.length - 1}
    action={owners.length === 1 && first.href
      ? { href: first.href }
      : { open: open === true, show: () => (open = true) }}
    bind:ref={opener}
  >
    {#snippet marks()}{@render mark(first, true)}{/snippet}
  </OrganizationSummaryButton>
  {#if owners.length > 1 && open !== undefined}
    <Dialog
      variant="participant-action"
      bind:open
      title={m.project_create_owner_heading()}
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
      <ul class="grid gap-1">
        {#each owners as owner (owner.organization.organizationSlug)}
          <li>
            {#if !owner.href}
              <span class="flex min-h-11 items-center gap-3 px-2 wrap-anywhere">
                {@render mark(owner, false)}
                <bdi>{owner.organization.name}</bdi>
              </span>
            {:else}
              <Button
                variant="unstyled"
                class="
                  flex min-h-11 w-full cursor-pointer items-center gap-3
                  rounded-md px-2 text-start wrap-anywhere
                  hover:bg-sky-lightest hover:underline
                  focus-visible:outline-2 focus-visible:outline-primary-base
                "
                href={owner.href}
              >
                {@render mark(owner, false)}
                <bdi>{owner.organization.name}</bdi>
              </Button>
            {/if}
          </li>
        {/each}
      </ul>
    </Dialog>
  {/if}
{/if}
