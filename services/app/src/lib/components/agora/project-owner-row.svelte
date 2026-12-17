<script lang="ts">
  import type { ProjectOwnershipState } from "#lib/api/project-ownership.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Popover from "$ui/shared/popover.svelte";

  import OrganizationIdentity from "./organization-identity.svelte";
  import { membersHref, profileHref } from "./organization-links.js";
  import { isSameTabClick } from "./organization-navigation.js";

  let {
    id,
    owner,
    admin,
    removable,
    disabled,
    onremove,
    onfollow,
  }: {
    id: string;
    owner: ProjectOwnershipState["owners"][number];
    admin: boolean;
    removable: boolean;
    disabled: boolean;
    onremove: (trigger: HTMLButtonElement | null) => void;
    onfollow: (href: string) => void;
  } = $props();
  const href = $derived(
    admin
      ? profileHref(owner.organizationSlugId)
      : owner.organizationHandle &&
          exploreOrganizationHref(owner.organizationHandle),
  );
  const label = $derived(m.org_actions({ name: owner.name }));
  let triggerRef = $state.raw<HTMLButtonElement | null>(null);
  let open = $state(false);
  let requestRemoval = false;
  const actionClass =
    "min-h-11 w-full justify-start gap-3 px-3 text-start whitespace-normal";

  function follow(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
    open = false;
    if (isSameTabClick(event)) onfollow(event.currentTarget.href);
  }

  function closeMenu(event: Event) {
    if (!requestRemoval) return;
    requestRemoval = false;
    event.preventDefault();
    // Hand focus to the confirmation only after the popup releases it.
    if (triggerRef?.isConnected && removable && !disabled) onremove(triggerRef);
  }
</script>

<li
  {id}
  tabindex="-1"
  class="flex min-w-0 items-center justify-between gap-2 px-3 py-2"
>
  {#if href}
    <Button
      variant="unstyled"
      class="
        min-w-0 flex-1 rounded-lg py-1 text-start
        hover:text-primary-dark
        focus-visible:outline-2 focus-visible:outline-primary-base
      "
      {href}
      onclick={follow}
    >
      <OrganizationIdentity organization={owner} />
    </Button>
  {:else}
    <OrganizationIdentity organization={owner} />
  {/if}
  {#if removable || href}
    <Popover
      {label}
      raised
      bind:open
      bind:triggerRef
      contentProps={{
        dir: getTextDirection(),
        class: "w-66 p-2",
        onCloseAutoFocus: closeMenu,
      }}
    >
      {#snippet triggerButton({ props })}
        <Button
          {...props}
          variant="quiet"
          size="icon"
          class="size-11"
          aria-label={label}
          title={label}
        >
          <Icon name="more" size={18} />
        </Button>
      {/snippet}
      {#if href}
        <Button
          variant="quiet"
          size="control"
          class={actionClass}
          {href}
          onclick={follow}
        >
          <Icon name="building" size={16} />
          {admin ? m.org_profile_edit() : m.org_view_public()}
        </Button>
      {/if}
      {#if admin}
        <Button
          variant="quiet"
          size="control"
          class={actionClass}
          href={membersHref(owner.organizationSlugId)}
          onclick={follow}
        >
          <Icon name="people" size={16} />
          {m.project_ownership_manage_members()}
        </Button>
      {/if}
      {#if removable}
        <Button
          variant="danger"
          size="control"
          class={actionClass}
          aria-haspopup="dialog"
          {disabled}
          onclick={() => {
            requestRemoval = true;
            open = false;
          }}
        >
          <Icon name="minus" size={16} />
          {m.project_ownership_remove()}
        </Button>
      {/if}
    </Popover>
  {/if}
</li>
