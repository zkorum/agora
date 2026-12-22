<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";

  import Button from "$ui/shared/button.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import type { ButtonProps } from "$ui/shared/view-types.js";

  import { observeFloatingAction } from "./workspace-action-placement.js";

  interface Props {
    label: string;
    mobile?: "icon" | { label: string; docked?: boolean };
    size?: "control" | "md";
    icon?: "plus" | "pencil" | "mobile-only";
    onclick: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
    disabled?: boolean;
    loading?: boolean;
    ref?: HTMLElement | null;
    class?: ButtonProps["class"];
    [key: `data-${string}`]: string | undefined;
  }

  let {
    label,
    mobile,
    size = "control",
    icon = "plus",
    onclick,
    disabled = false,
    loading = false,
    ref = $bindable(null),
    class: className,
    ...attributes
  }: Props = $props();

  const desktop = new MediaQuery(desktopMediaQueries.md);
  const floating = $derived(desktop.current ? undefined : mobile);
  const docked = $derived(floating !== "icon" && floating?.docked);
  const visibleLabel = $derived(
    floating === "icon" ? undefined : (floating?.label ?? label),
  );
</script>

<div
  class={floating
    ? `
      fixed inset-e-[15px] bottom-(--workspace-action-bottom) z-10 flex
      max-w-[calc(100%-30px)] rounded-full bg-sky-white
      group-data-scrolling-away/workspace:not-has-focus-visible:not-has-aria-busy:pointer-events-none
      group-data-scrolling-away/workspace:not-has-focus-visible:not-has-aria-busy:translate-y-[calc(100%+var(--workspace-action-bottom)+8px)]
      group-data-scrolling-away/workspace:not-has-focus-visible:not-has-aria-busy:opacity-0
      has-focus-visible:transition-none
      has-enabled:not-active:shadow-sm
      motion-safe:transition-[translate,opacity] motion-safe:duration-200
    `
    : "contents"}
  {@attach floating && observeFloatingAction}
  data-workspace-floating-action={floating ? "" : undefined}
  data-workspace-docked-action={docked ? "" : undefined}
>
  <Button
    {...attributes}
    variant="solid"
    size={floating ? "control" : size}
    bind:ref
    {disabled}
    {loading}
    {onclick}
    aria-haspopup="dialog"
    aria-label={visibleLabel !== label ? label : undefined}
    class={[
      "max-w-full min-w-0",
      className,
      floating && "max-md:min-h-14 max-md:rounded-full",
      floating === "icon" && "max-md:size-14 max-md:p-0",
    ]}
  >
    {#if !loading && (icon !== "mobile-only" || floating)}
      <span
        class={[
          "shrink-0",
          floating === "icon" ? "size-5" : "size-[16px]",
          icon === "pencil" ? "icon-[lucide--pencil]" : "icon-[lucide--plus]",
        ]}
        aria-hidden="true"
      ></span>
    {/if}
    {#if visibleLabel !== undefined}
      <span class="min-w-0 wrap-anywhere whitespace-normal">
        {visibleLabel}
      </span>
    {/if}
  </Button>
</div>
