<script lang="ts">
  import GradientButton from "$ui/shared/gradient-button.svelte";

  let {
    href,
    label,
    download,
    variant = "primary",
  }: {
    href: string;
    label: string;
    download?: string;
    variant?: "primary" | "secondary" | "soft";
  } = $props();
</script>

<GradientButton
  {href}
  {download}
  {variant}
  class="
    max-w-full text-center wrap-anywhere
    max-sm:w-full
    [&&]:h-auto [&&]:min-h-10 [&&]:py-2 [&&]:whitespace-normal
  "
>
  {label}
</GradientButton>
