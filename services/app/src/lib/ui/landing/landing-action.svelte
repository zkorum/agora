<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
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

  const external = $derived(
    download === undefined && /^https?:\/\//.test(href),
  );
</script>

<GradientButton
  {href}
  {download}
  {variant}
  target={external ? "_blank" : undefined}
  trailingIcon={external
    ? "icon-[lucide--external-link] size-4 shrink-0"
    : undefined}
  class="
    max-w-full text-center wrap-anywhere
    max-sm:w-full
    [&&]:h-auto [&&]:min-h-10 [&&]:py-2 [&&]:whitespace-normal
  "
>
  {label}
  {#if external}
    <span class="sr-only">{m.project_credits_external_hint()}</span>
  {/if}
</GradientButton>
