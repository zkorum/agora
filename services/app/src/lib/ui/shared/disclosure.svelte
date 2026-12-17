<script lang="ts">
  import { Collapsible } from "bits-ui";
  import type { Snippet } from "svelte";

  import ContextualHelpButton from "./contextual-help-button.svelte";

  let {
    label,
    children,
    contextualTopic,
    open = $bindable(false),
  }: {
    children: Snippet;
    open?: boolean;
  } & (
    | { label: string; contextualTopic?: never }
    | { contextualTopic: string; label?: never }
  ) = $props();
</script>

<Collapsible.Root bind:open class="mt-4">
  {#if contextualTopic !== undefined}
    <Collapsible.Trigger>
      {#snippet child({ props })}
        <ContextualHelpButton {...props} topic={contextualTopic} />
      {/snippet}
    </Collapsible.Trigger>
  {:else}
    <Collapsible.Trigger
      class="
        group/disclosure mb-3 inline-flex cursor-pointer items-center gap-2
        text-start text-primary-dark
        focus-visible:outline-primary-base
      "
    >
      <span
        aria-hidden="true"
        class="
          icon-[lucide--chevron-down] size-4
          group-aria-expanded/disclosure:rotate-180
        "
      ></span>{label}
    </Collapsible.Trigger>
  {/if}
  <Collapsible.Content>{@render children()}</Collapsible.Content>
</Collapsible.Root>
