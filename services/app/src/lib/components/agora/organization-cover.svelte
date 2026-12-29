<script lang="ts">
  import { coverImageSrcset } from "$logic/shared/managed-image.js";

  import { organizationImageFallback } from "./organization-image.js";

  let {
    src,
    alt,
    class: className,
    sizes = "(max-width: 960px) 100vw, 960px",
    onFailure,
  }: {
    src: string;
    alt: string;
    class: string;
    sizes?: string;
    onFailure?: () => void;
  } = $props();

  let srcset = $derived(coverImageSrcset(src));

  function fail() {
    if (srcset) srcset = undefined;
    else onFailure?.();
  }
</script>

{#key srcset ?? src}
  <img
    sizes={srcset ? sizes : undefined}
    {srcset}
    {src}
    {alt}
    referrerpolicy="no-referrer"
    class={className}
    {@attach organizationImageFallback(fail)}
  />
{/key}
