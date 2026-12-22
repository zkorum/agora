<script lang="ts">
  import Button from "$ui/shared/button.svelte";
  import { newTabTarget } from "$ui/shared/link-target.js";

  let {
    links,
    allowExternalLinks,
  }: {
    links: readonly { label: string; href: string }[];
    allowExternalLinks: boolean;
  } = $props();
</script>

<div class="flex flex-wrap gap-x-2">
  {#each links as link (link.href)}
    <Button
      {...allowExternalLinks
        ? {
            href: link.href,
            target: newTabTarget(),
            rel: "noopener noreferrer",
          }
        : { disabled: true }}
      variant="ghost"
      size="control"
      class="min-h-11 max-w-full ps-2 pe-2 text-start"
      trailingIcon="icon-[lucide--external-link] size-3.5 shrink-0"
    >
      <span class="min-w-0 wrap-anywhere whitespace-normal">{link.label}</span>
    </Button>
  {/each}
</div>
