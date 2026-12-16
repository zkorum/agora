<script lang="ts">
  import ParticipantCreditMark from "./participant-credit-mark.svelte";

  let {
    organization,
  }: {
    organization: {
      name: string;
      organizationHandle?: string;
      imageUrl?: string;
    };
  } = $props();
</script>

<span class="flex min-w-0 items-center gap-2 text-start">
  <ParticipantCreditMark
    credit={{ name: organization.name, image: organization.imageUrl }}
    size="compact"
  />
  <span class="grid min-w-0 justify-items-start gap-0.5 wrap-anywhere">
    <bdi class="font-medium">{organization.name}</bdi>
    {#if organization.organizationHandle}
      <bdi dir="ltr" class="text-sm font-normal text-ink-light"
        >@{organization.organizationHandle}</bdi
      >
    {/if}
  </span>
</span>
