<script lang="ts">
  import { Button } from "bits-ui";

  import Spinner from "./spinner.svelte";
  import type {
    ButtonAnchorProps,
    ButtonProps,
    ButtonSize,
    ButtonVariant,
  } from "./view-types.js";

  let {
    variant = "primary",
    size = "md",
    disabled = false,
    loading = false,
    trailingIcon,
    class: className = "",
    children,
    ref = $bindable(null),
    ...attributes
  }: ButtonProps = $props();

  const unavailable = $derived(loading || disabled === true);
  // Native disabling drops keyboard focus. Keep ordinary actions focusable
  // during a request, but retain native disabling for submit and reset.
  const pendingAction = $derived(
    loading &&
      !disabled &&
      attributes.href === undefined &&
      (attributes.type ?? "button") === "button",
  );

  function blockActivation(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }
  const baseClasses =
    "inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap no-underline cursor-pointer transition-[background-color,border-color,color,box-shadow,opacity,scale] duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-base focus-visible:ring-offset-2 active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none motion-reduce:transition-none motion-reduce:active:scale-100";

  const variantClasses: Record<ButtonVariant, string> = {
    unstyled: "",
    primary: "gradient-primary text-sky-white border-none",
    secondary: "bg-white text-primary-base border-none hover:bg-black/5",
    soft: "gradient-secondary hover:gradient-secondary-hover border border-gradient-border-light-purple text-primary-base shadow-md hover:shadow-card",
    outline:
      "bg-transparent text-primary-base border border-primary-base hover:bg-primary-lightest",
    "tinted-outline":
      "border border-primary-lighter bg-primary-lightest text-primary-dark hover:border-primary-base",
    ghost:
      "bg-transparent text-primary-base border-none hover:bg-primary-lightest",
    solid:
      "border border-primary-base bg-primary-base text-white hover:bg-primary-dark",
    neutral:
      "border border-sky-lighter bg-white text-ink-dark hover:bg-sky-lightest",
    quiet:
      "border border-transparent bg-transparent text-ink-dark hover:bg-sky-lighter",
    danger:
      "border border-sky-lighter bg-white text-red-darkest hover:bg-red-lightest",
  };

  const sizeClasses: Record<ButtonSize, string> = {
    sm: "h-8 px-4 text-sm rounded-button-sm",
    md: "h-10 px-6 text-base rounded-button-md",
    lg: "h-12 px-8 text-lg rounded-button-lg",
    block: "h-12 w-full shrink-0 px-8 text-lg rounded-button-lg",
    control: "min-h-10 gap-2 rounded-lg px-4 py-2 text-sm",
    icon: "size-10 shrink-0 gap-2 rounded-lg p-2 text-sm",
  };

  let computedClass = $derived(
    variant === "unstyled"
      ? className
      : [baseClasses, variantClasses[variant], sizeClasses[size], className],
  );

  let anchorClass = $derived([
    computedClass,
    unavailable && "opacity-60 pointer-events-none",
  ]);

  function handleAnchorClick(
    event: Parameters<NonNullable<ButtonAnchorProps["onclick"]>>[0],
  ): void {
    if (unavailable) {
      blockActivation(event);
      return;
    }
    if (attributes.href !== undefined) attributes.onclick?.(event);
  }
</script>

{#snippet content()}
  <!-- Unstyled controls own their layout, including the indicator position. -->
  {#if loading && variant !== "unstyled"}<Spinner />{/if}
  {#if loading && size === "icon"}
    <span class="sr-only">{@render children()}</span>
  {:else}
    {@render children()}
    {#if trailingIcon && !loading}
      <span class={trailingIcon} aria-hidden="true"></span>
    {/if}
  {/if}
{/snippet}

{#if attributes.href !== undefined}
  <Button.Root
    {...attributes}
    bind:ref
    disabled={unavailable}
    aria-busy={loading || attributes["aria-busy"]}
    role={unavailable ? "link" : attributes.role}
    tabindex={unavailable ? -1 : attributes.tabindex}
    rel={attributes.rel ??
      (attributes.target === "_blank" ? "noopener noreferrer" : undefined)}
    class={anchorClass}
    aria-disabled={unavailable || attributes["aria-disabled"]}
    onclick={handleAnchorClick}
  >
    {@render content()}
  </Button.Root>
{:else}
  <Button.Root
    {...attributes}
    bind:ref
    disabled={unavailable && !pendingAction}
    aria-disabled={pendingAction || attributes["aria-disabled"]}
    aria-busy={loading || attributes["aria-busy"]}
    onclick={pendingAction ? blockActivation : attributes.onclick}
    type={attributes.type ?? "button"}
    class={[computedClass, pendingAction && "cursor-wait opacity-60"]}
  >
    {@render content()}
  </Button.Root>
{/if}
