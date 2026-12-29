<script lang="ts">
  import type { Snippet } from "svelte";

  import Button from "$ui/shared/button.svelte";

  let {
    href,
    name,
    label,
    about,
    mark,
    footer,
    actions,
  }: {
    href: string;
    name: string;
    label?: string;
    about?: string;
    mark: Snippet;
    footer: Snippet;
    actions?: Snippet;
  } = $props();
  const id = $props.id();
</script>

<li class="relative isolate grid min-w-0">
  <Button
    variant="unstyled"
    {href}
    aria-label={label}
    aria-describedby={label ? id : undefined}
    class="
      flex min-w-0 flex-col items-start gap-3 rounded-xl border
      border-sky-lighter bg-sky-white p-5 text-start
      hover:border-primary-light hover:bg-sky-lightest
      focus-visible:outline-2 focus-visible:outline-offset-2
      focus-visible:outline-primary-base
    "
  >
    <span class={["flex w-full min-w-0", actions && "pe-11"]}>
      {@render mark()}
    </span>
    <bdi class="text-lg font-semibold wrap-anywhere text-ink-dark">{name}</bdi>
    {#if about}
      <bdi class="line-clamp-2 text-sm wrap-anywhere text-ink-base">{about}</bdi
      >
    {/if}
    <span
      {id}
      class="
        mt-auto flex w-full flex-wrap items-center gap-2 border-t
        border-sky-lighter pt-3 text-sm text-ink-base
      "
    >
      {@render footer()}
    </span>
  </Button>
  {#if actions}
    <div class="absolute inset-e-3 top-3">{@render actions()}</div>
  {/if}
</li>
