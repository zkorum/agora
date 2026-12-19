<script lang="ts">
  import { tick } from "svelte";

  import type { ProjectCreationOrganization } from "#lib/api/project-creation.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import FieldLabel from "$ui/shared/field-label.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import OrganizationIdentity from "./organization-identity.svelte";
  import OrganizationPicker from "./organization-picker.svelte";

  let {
    organizations,
    value = $bindable(),
    disabled,
    dir,
  }: {
    organizations: readonly ProjectCreationOrganization[];
    value: readonly string[];
    disabled: boolean;
    dir: "ltr" | "rtl";
  } = $props();

  const id = $props.id();
  let adding = $state(false);
  const owners = $derived(
    organizations.filter((org) => value.includes(org.organizationSlugId)),
  );
  const remaining = $derived(
    owners.length && owners.every((org) => org.canManageOwners)
      ? organizations.filter(
          (org) =>
            org.canManageOwners && !value.includes(org.organizationSlugId),
        )
      : [],
  );

  async function focus(target: string) {
    await tick();
    document.getElementById(`${id}-${target}`)?.focus();
  }

  function selectOwner(owner: string) {
    adding = false;
    value = owner ? [owner] : [];
  }

  function addOwner(owner: string) {
    if (!owner) return;
    value = [...value, owner];
    adding = false;
    void focus(`remove-${owner}`);
  }

  function removeOwner(index: number) {
    const next = owners[index + 1] ?? owners[index - 1];
    value = value.filter((owner) => owner !== owners[index].organizationSlugId);
    adding = false;
    void focus(
      value.length === 1 ? "owner" : `remove-${next.organizationSlugId}`,
    );
  }
</script>

<div class="flex min-w-0 flex-col gap-2" {dir}>
  {#if owners.length > 1}
    <FieldLabel
      id={`${id}-label`}
      text={m.project_create_owner_heading()}
      required
    />
    <span hidden id={`${id}-remove`}>{m.project_ownership_remove()}</span>
    <ul
      aria-labelledby={`${id}-label`}
      class="
        m-0 divide-y divide-sky-lighter rounded-xl border border-sky-lighter p-0
      "
    >
      {#each owners as owner, index (owner.organizationSlugId)}
        {@const slug = owner.organizationSlugId}
        <li
          class="
            flex min-w-0 items-center justify-between gap-2 py-1 ps-4 pe-1
          "
        >
          <span id={`${id}-identity-${slug}`} class="min-w-0 py-1">
            <OrganizationIdentity organization={owner} />
          </span>
          <Button
            id={`${id}-remove-${slug}`}
            variant="quiet"
            size="icon"
            class="size-11"
            {disabled}
            aria-labelledby={`${id}-remove ${id}-identity-${slug}`}
            title={m.project_ownership_remove()}
            onclick={() => {
              removeOwner(index);
            }}
          >
            <Icon name="close" size={16} />
          </Button>
        </li>
      {/each}
    </ul>
  {:else}
    <OrganizationPicker
      id={`${id}-owner`}
      {dir}
      {organizations}
      label={m.org_managing()}
      placeholder={m.project_create_choose_organization()}
      bind:value={() => value[0] ?? "", selectOwner}
      {disabled}
      required
    />
  {/if}
  {#if remaining.length}
    {#if adding}
      <div class="flex min-w-0 items-end gap-2">
        <OrganizationPicker
          id={`${id}-picker`}
          {dir}
          organizations={remaining}
          label={m.project_create_add_co_owner()}
          placeholder={m.project_create_choose_organization()}
          bind:value={() => "", addOwner}
          {disabled}
        />
        <Button
          size="icon"
          variant="quiet"
          class="mb-1.5 size-11"
          {disabled}
          aria-label={m.project_create_cancel()}
          onclick={() => {
            adding = false;
            void focus("add");
          }}
        >
          <Icon name="close" size={16} />
        </Button>
      </div>
    {:else}
      <Button
        id={`${id}-add`}
        variant="ghost"
        size="control"
        class="
          max-w-full self-start text-start wrap-anywhere whitespace-normal
        "
        {disabled}
        onclick={() => {
          adding = true;
          void focus("picker");
        }}
      >
        <Icon name="plus" size={16} />
        {m.project_create_add_co_owner()}
      </Button>
    {/if}
  {/if}
  {#if owners.length > 1 || adding}
    <p class="m-0 text-sm wrap-anywhere text-ink-light">
      {m.project_create_co_owner_hint()}
    </p>
  {/if}
</div>
