<script lang="ts">
  import { Collapsible } from "bits-ui";
  import { type Snippet, untrack } from "svelte";

  let {
    level,
    label,
    initialOpen = false,
    onManualToggle,
    heading,
    children,
  }: {
    level: "group" | "question";
    label: string;
    initialOpen?: boolean;
    onManualToggle?: (element: HTMLDetailsElement) => void;
    heading: Snippet;
    children: Snippet;
  } = $props();

  let element: HTMLDetailsElement;
  const initiallyOpen = untrack(() => initialOpen);
  let open = $state(initiallyOpen);

  function attachDetails(node: HTMLDetailsElement): void {
    element = node;
    open = node.open;
  }
</script>

<Collapsible.Root
  bind:open={
    () => open,
    (next) => {
      element.open = next;
      onManualToggle?.(element);
    }
  }
  aria-label={label}
  class={level === "group"
    ? "py-2"
    : `
      border-t border-border
      first:border-t-0
      open:pb-5
    `}
>
  {#snippet child({ props: rootProps })}
    <details
      {...rootProps}
      {...initiallyOpen ? { open: true } : {}}
      {@attach attachDetails}
      ontoggle={(event) => {
        open = event.currentTarget.open;
      }}
    >
      <Collapsible.Trigger
        class={[
          `
            group/trigger flex w-full cursor-pointer list-none justify-between
            gap-4 text-start transition-colors duration-150 ease-out
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-primary-base
            motion-reduce:transition-none
            [&::-webkit-details-marker]:hidden
          `,
          level === "group"
            ? `
              items-center rounded-xl bg-gradient-light-purple/20 px-5 py-4
              hover:bg-primary-lightest
              active:bg-primary-base/15
              sm:px-6
              [[open]>&]:bg-primary-lightest
            `
            : `
              items-start rounded-sm py-5
              hover:text-primary-dark
              active:text-primary-base
              [[open]>&]:pb-0 [[open]>&]:text-primary-dark
            `,
        ]}
      >
        {#snippet child({ props: triggerProps })}
          <!-- Bits handles activation after hydration. Prevent the native default
         from toggling it a second time. Let summary itself expose expanded state. -->
          <summary
            {...{
              ...triggerProps,
              type: undefined,
              disabled: undefined,
              "aria-expanded": undefined,
            }}
            onclickcapture={(event) => {
              event.preventDefault();
            }}
          >
            {@render heading()}
            <span
              aria-hidden="true"
              class={[
                `
                  inline-flex shrink-0 items-center justify-center
                  text-primary-base transition duration-150 ease-out
                  group-hover/trigger:text-primary-dark
                  motion-safe:group-hover/trigger:scale-105
                  motion-safe:group-active/trigger:scale-95
                  motion-reduce:transition-none
                `,
                level === "group" ? "size-8 rounded-full bg-white" : "h-6 w-7",
              ]}
            >
              <span
                class="
                  icon-[lucide--plus] size-5
                  [[open]>summary>span>&]:hidden
                "
              ></span>
              <span
                class="
                  icon-[lucide--minus] hidden size-5
                  [[open]>summary>span>&]:block
                "
              ></span>
            </span>
          </summary>
        {/snippet}
      </Collapsible.Trigger>
      <Collapsible.Content forceMount>{@render children()}</Collapsible.Content>
    </details>
  {/snippet}
</Collapsible.Root>
