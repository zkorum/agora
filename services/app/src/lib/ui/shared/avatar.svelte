<script lang="ts">
  import { Avatar } from "bits-ui";
  import type { DOMAttributes } from "svelte/elements";

  // The decorative mark is also used inside buttons, so render a span rather
  // than the primitive's default div and type its event target accordingly.
  type MarkProps = Omit<
    Avatar.RootProps,
    keyof DOMAttributes<HTMLDivElement> | "child" | "ref" | "aria-hidden"
  > &
    Omit<DOMAttributes<HTMLSpanElement>, "children">;

  let {
    author,
    class: className,
    copyClass = "text-xs font-normal text-ink-light",
    rootProps = {},
    ref = $bindable(null),
  }: {
    author: { name: string; initials: string; detail: string };
    class?: Avatar.RootProps["class"];
    copyClass?: Avatar.RootProps["class"];
    rootProps?: MarkProps;
    ref?: Avatar.RootProps["ref"];
  } = $props();
</script>

<span
  class={[
    "inline-flex max-w-full min-w-0 items-center gap-(--avatar-gap,10px)",
    className,
  ]}
>
  <Avatar.Root
    {...rootProps}
    bind:ref
    class={[
      `
        grid size-(--avatar-size,32px) shrink-0 place-items-center
        rounded-(--avatar-radius,8px)
        bg-(--avatar-background,var(--sky-lighter))
        text-(length:--avatar-initials-size,11px)
        text-(--avatar-color,var(--ink-light))
      `,
      rootProps.class,
    ]}
    aria-hidden="true"
  >
    {#snippet child({ props })}
      <span {...props}
        ><Avatar.Fallback>{author.initials}</Avatar.Fallback></span
      >
    {/snippet}
  </Avatar.Root>
  <span
    class={[
      `
        [display:var(--avatar-copy-display,flex)] min-w-0 flex-col
        gap-(--avatar-copy-gap,0) wrap-anywhere
      `,
      copyClass,
    ]}
  >
    <span>{author.name}</span>
    {#if author.detail}<span class="text-ink-light">{author.detail}</span>{/if}
  </span>
</span>
