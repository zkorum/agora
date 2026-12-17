<script lang="ts">
  import Button from "./button.svelte";

  let {
    href,
    title,
    description,
    label,
  }: { href: string; title: string; description?: string; label?: string } =
    $props();
</script>

<Button
  variant="unstyled"
  {href}
  aria-label={label}
  class="
    flex min-h-12 w-full min-w-0 items-center gap-3 rounded-lg px-4 py-3
    text-start
    hover:bg-sky-lightest
    focus-visible:outline-2 focus-visible:outline-primary-base
  "
>
  <span class="grid min-w-0 flex-1 gap-1 wrap-anywhere">
    <bdi class="text-sm font-semibold text-ink-dark">{title}</bdi>
    {#if description}<span class="text-sm text-ink-light">{description}</span
      >{/if}
  </span>
  <span
    aria-hidden="true"
    class="
      icon-[lucide--chevron-right] size-4 shrink-0 text-ink-light
      rtl:rotate-180
    "
  ></span>
</Button>
