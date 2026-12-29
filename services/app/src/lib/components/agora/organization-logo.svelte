<script lang="ts">
  import type { Attachment } from "svelte/attachments";

  import { fileImagePreview } from "$logic/shared/file-image-preview.js";
  import { isApiImage, managedLogoUrls } from "$logic/shared/managed-image.js";

  import { fitOrganizationLogo } from "./fit-organization-logo.js";
  import { organizationImageFallback } from "./organization-image.js";

  const sizes = {
    compact: "[--logo-height:1.75rem] max-w-16 text-xs",
    summary: `
      [--logo-height:1.75rem] max-w-14 text-xs
      @sm/credits:[--logo-height:2.25rem] @sm/credits:max-w-20
    `,
    default: "[--logo-height:2.25rem] max-w-20 text-xs",
    detail: "[--logo-height:3rem] max-w-[min(7rem,100%)] text-base",
    large: "[--logo-height:3.5rem] max-w-[min(10rem,100%)] text-lg",
  };

  let {
    name,
    initials,
    image,
    alt = "",
    size = "default",
  }: {
    name: string;
    initials?: string;
    image?: string | File | Attachment<HTMLImageElement>;
    alt?: string;
    size?: keyof typeof sizes;
  } = $props();

  const logo = $derived(
    typeof image === "string" ? managedLogoUrls(image) : undefined,
  );
  let source = $derived(logo?.normalized ?? image);
  const normalized = $derived(logo !== undefined && source === logo.normalized);
  const crossOrigin = $derived(
    !normalized && typeof source === "string" && isApiImage(source)
      ? "anonymous"
      : undefined,
  );
  const fit: Attachment<HTMLImageElement> = (element) =>
    fitOrganizationLogo({ image: element, normalized });

  function onFailure() {
    source = normalized ? logo?.master : undefined;
  }

  const fallback = $derived(
    initials ??
      name
        .trim()
        .split(/\s+/u)
        .slice(0, 2)
        .map((word) => Array.from(word)[0])
        .join("")
        .toUpperCase(),
  );
</script>

<span
  aria-hidden={alt && source ? undefined : true}
  class={[
    "inline-flex h-(--logo-height) shrink-0 items-center justify-center",
    sizes[size],
    source
      ? "w-[calc(var(--logo-height)*var(--logo-ratio,1))]"
      : `
        w-(--logo-height) overflow-hidden rounded-lg bg-primary-lightest
        font-semibold text-primary-dark
      `,
  ]}
>
  {#if source}
    {#key source}
      <img
        class="size-full object-contain"
        crossorigin={crossOrigin}
        src={typeof source === "string" ? source : undefined}
        {alt}
        referrerpolicy="no-referrer"
        {@attach typeof source === "string"
          ? undefined
          : typeof source === "function"
            ? source
            : fileImagePreview(source)}
        {@attach organizationImageFallback(onFailure)}
        {@attach fit}
      />
    {/key}
  {:else}
    {size === "summary" ? Array.from(fallback).slice(0, 2).join("") : fallback}
  {/if}
</span>
