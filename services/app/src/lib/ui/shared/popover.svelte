<script lang="ts">
  import { Popover } from "bits-ui";

  import AnchoredPopupOverlay from "./anchored-popup-overlay.svelte";
  import Button from "./button.svelte";

  type Props = Omit<Popover.RootProps, "children"> & {
    label: NonNullable<Popover.ContentProps["aria-label"]>;
    children: NonNullable<Popover.ContentProps["children"]>;
    triggerProps?: Omit<Popover.TriggerProps, "child" | "children" | "ref">;
    contentProps?: Omit<
      Popover.ContentProps,
      "child" | "children" | "ref" | "role" | "aria-label"
    >;
    triggerRef?: Popover.TriggerProps["ref"];
    portalProps?: Omit<Popover.PortalProps, "children">;
    raised?: boolean;
  } & (
      | {
          trigger: NonNullable<Popover.TriggerProps["children"]>;
          triggerButton?: never;
        }
      | {
          triggerButton: NonNullable<Popover.TriggerProps["child"]>;
          trigger?: never;
        }
    );

  let {
    open = $bindable(false),
    label,
    trigger,
    triggerButton,
    children,
    triggerProps = {},
    contentProps = {},
    triggerRef = $bindable(null),
    portalProps,
    raised = false,
    ...rootProps
  }: Props = $props();
</script>

<Popover.Root {...rootProps} bind:open>
  <Popover.Trigger {...triggerProps} bind:ref={triggerRef}>
    {#snippet child(args)}
      {#if triggerButton}
        {@render triggerButton(args)}
      {:else}
        <Button {...args.props} variant="neutral" size="control">
          {@render trigger?.()}
        </Button>
      {/if}
    {/snippet}
  </Popover.Trigger>
  <Popover.Portal {...portalProps}>
    <AnchoredPopupOverlay
      {open}
      anchor={triggerRef}
      kind="popover"
      layer={raised ? "z-99" : "z-79"}
    />
    <Popover.Content
      align="end"
      sideOffset={6}
      collisionPadding={12}
      {...contentProps}
      role="dialog"
      aria-label={label}
      class={[
        `
          z-80
          max-h-(--bits-popover-content-available-height,calc(var(--viewport-height)*0.8))
          max-w-[calc(100vw-24px)] overflow-auto rounded-xl border
          border-sky-lighter bg-sky-white text-ink-dark
          shadow-[0_6px_24px_color-mix(in_srgb,var(--ink-darker)_18%,transparent)]
        `,
        contentProps.class,
        raised && "[&&]:z-100",
      ]}
      data-shared-popover
    >
      {@render children()}
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>
