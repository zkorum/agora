<script lang="ts">
  import { ownershipOrganizationLabel } from "#lib/api/project-ownership.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Combobox from "$ui/shared/combobox.svelte";
  import Select from "$ui/shared/select.svelte";
  import { shouldShowSelectionSearch } from "$ui/shared/selection.js";

  import OrganizationIdentity from "./organization-identity.svelte";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";

  interface Organization {
    organizationSlugId: string;
    name: string;
    organizationHandle?: string;
    imageUrl?: string;
    disabled?: boolean;
    disabledReason?: string;
  }

  let {
    organizations,
    value = $bindable(),
    label,
    placeholder,
    hint,
    disabled = false,
    required = false,
    dir,
    id,
  }: {
    organizations: readonly Organization[];
    value: string;
    label: string;
    placeholder: string;
    hint?: string;
    disabled?: boolean;
    required?: boolean;
    dir?: "ltr" | "rtl";
    id?: string;
  } = $props();

  const items = $derived(
    organizations.map((organization) => ({
      organization,
      value: organization.organizationSlugId,
      label: ownershipOrganizationLabel(organization),
      disabled: organization.disabled,
      description: organization.disabledReason,
    })),
  );
  const field = $derived({
    label,
    placeholder,
    hint,
    disabled,
    items,
    dir: dir ?? getTextDirection(),
    rootProps: { required },
  });

  function select(next: string | undefined) {
    value = next ?? "";
  }
</script>

{#snippet identity(item: (typeof items)[number])}
  <OrganizationIdentity organization={item.organization} />
{/snippet}

{#if shouldShowSelectionSearch(items.length)}
  <Combobox
    type="single"
    variant="field"
    {...field}
    inputProps={{ id }}
    itemLabel={identity}
    bind:value={() => value, select}
  >
    {#snippet leading(item: (typeof items)[number] | undefined)}
      {#if item}
        <ParticipantCreditMark
          credit={{
            name: item.organization.name,
            image: item.organization.imageUrl,
          }}
          size="compact"
        />
      {/if}
    {/snippet}
  </Combobox>
{:else}
  <Select
    type="single"
    variant="field"
    {...field}
    triggerProps={{ id }}
    itemLabel={identity}
    triggerLabel={identity}
    bind:value={() => value, select}
  />
{/if}
