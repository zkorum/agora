<script lang="ts" generics="Section extends string">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  interface Target {
    section: Section;
    targetId: string;
    label: string;
  }
  let {
    sections,
    disabled,
    onSelect,
  }: {
    sections: readonly Target[];
    disabled: boolean;
    onSelect: (target: Target) => void;
  } = $props();
</script>

{#if sections.length > 1}
  <div
    class="
      flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-red-darkest
    "
  >
    <span>{m.project_form_check_sections()}</span>
    {#each sections as target (target.section)}
      <Button
        href={`#${target.targetId}`}
        variant="unstyled"
        class="underline"
        {disabled}
        onclick={(event: MouseEvent) => {
          event.preventDefault();
          onSelect(target);
        }}>{target.label}</Button
      >
    {/each}
  </div>
{/if}
