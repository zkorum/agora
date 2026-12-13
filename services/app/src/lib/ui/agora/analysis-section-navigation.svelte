<script lang="ts" generics="Value extends string">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    id,
    sections,
    value,
    onselect,
  }: {
    id: string;
    sections: readonly { value: Value; label: string }[];
    value: NoInfer<Value>;
    onselect: (value: NoInfer<Value>) => void;
  } = $props();
</script>

<nav
  {id}
  data-analysis-tabs
  aria-label={m.polis_analysis_sections()}
  class="
    flex min-w-0 scroll-mt-[calc(var(--analysis-sticky-top,0px)+0.5rem)]
    flex-wrap items-center gap-1.5
  "
>
  {#each sections as section (section.value)}
    <Button
      variant="unstyled"
      aria-current={value === section.value ? "page" : undefined}
      class="
        min-h-9 max-w-full cursor-pointer rounded-lg border border-transparent
        bg-sky-lighter px-2.5 py-1 text-sm font-medium wrap-anywhere
        text-ink-base
        hover:border-primary-light
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-primary-base
        aria-[current=page]:border-primary-base
        aria-[current=page]:bg-primary-lightest
        aria-[current=page]:text-primary-dark
      "
      onclick={() => {
        onselect(section.value);
      }}>{section.label}</Button
    >
  {/each}
</nav>
