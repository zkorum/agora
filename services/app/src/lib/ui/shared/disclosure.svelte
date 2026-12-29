<script lang="ts">
  import { Collapsible } from "bits-ui";
  import type { Snippet } from "svelte";

  import ContextualHelpButton from "./contextual-help-button.svelte";

  let {
    variant,
    label,
    summary,
    heading,
    triggerId,
    children,
    contextualTopic,
    open = $bindable(false),
  }: {
    children: Snippet;
    open?: boolean;
  } & (
    | {
        variant: "row";
        label: string;
        summary: Snippet | string;
        heading?: "h2" | "h3" | "h4" | "h5" | "h6";
        triggerId?: string;
        contextualTopic?: never;
      }
    | {
        variant?: never;
        summary?: never;
        heading?: never;
        triggerId?: never;
        label: string;
        contextualTopic?: never;
      }
    | {
        variant?: never;
        summary?: never;
        heading?: never;
        triggerId?: never;
        contextualTopic: string;
        label?: never;
      }
  ) = $props();
</script>

<Collapsible.Root bind:open class={variant === "row" ? "min-w-0" : "mt-4"}>
  {#if variant === "row"}
    <svelte:element this={heading ?? "div"}>
      <Collapsible.Trigger
        id={triggerId}
        class="
          group/disclosure flex min-h-11 w-full cursor-pointer items-center
          gap-3 rounded-sm py-1 text-start text-ink-dark
          hover:text-primary-dark
          focus-visible:outline-2 focus-visible:outline-primary-base
        "
      >
        <span class="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
          <span dir="auto" class="font-semibold">{label}</span>
          <span class="text-sm text-ink-base">
            {#if typeof summary === "function"}
              {@render summary()}
            {:else}
              {summary}
            {/if}
          </span>
        </span>
        <span
          aria-hidden="true"
          class="
            icon-[lucide--chevron-down] size-5 shrink-0
            group-aria-expanded/disclosure:rotate-180
          "
        ></span>
      </Collapsible.Trigger>
    </svelte:element>
  {:else if contextualTopic !== undefined}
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
  <Collapsible.Content class={variant === "row" ? "pt-3" : undefined}>
    {#if variant !== "row" || open}
      {@render children()}
    {/if}
  </Collapsible.Content>
</Collapsible.Root>
