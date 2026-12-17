<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import ErrorState from "$ui/shared/error-state.svelte";

  let {
    notFoundTitle,
    loadErrorTitle,
    destination,
  }: {
    notFoundTitle?: string;
    loadErrorTitle?: string;
    destination?: { href: string; label: string };
  } = $props();

  const missing = $derived(page.status === 404 || page.status === 410);
  const transient = $derived(
    page.status >= 500 || page.status === 408 || page.status === 429,
  );
  const title = $derived(
    missing
      ? (notFoundTitle ?? m.error_page_not_found())
      : (loadErrorTitle ?? m.error_page_load()),
  );

  function reload() {
    window.location.reload();
  }
</script>

<svelte:head>
  <title>{title} · {m.brand_name()}</title>
</svelte:head>

<div class="grid min-h-[60vh] grid-cols-1 items-center">
  <ErrorState
    {title}
    {missing}
    description={transient
      ? m.error_page_load_description()
      : m.error_page_not_found_description()}
    href={destination?.href}
    label={destination?.label}
    retry={transient ? reload : undefined}
  />
</div>
