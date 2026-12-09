<script lang="ts">
  import type { Snippet } from "svelte";

  import Button from "./button.svelte";

  let {
    href,
    label,
    children,
  }: { href: string; label?: string; children: Snippet } = $props();
</script>

<!-- The table row contains the stretched link; only secondary controls sit above it. -->
<Button
  {href}
  aria-label={label}
  variant="unstyled"
  data-collection-primary-link
  class="
    inline-flex w-fit max-w-full min-w-0 items-center gap-2 rounded-sm
    text-start font-semibold wrap-anywhere
    after:absolute after:inset-0
    hover:underline
    focus-visible:outline-2 focus-visible:outline-primary-base
  "
>
  {@render children()}
</Button>
