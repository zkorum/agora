<script lang="ts">
  import Button from "$ui/shared/button.svelte";
  import type { ButtonNativeProps } from "$ui/shared/view-types.js";

  let {
    label,
    outlined,
    children,
    onclick,
    ...trigger
  }: ButtonNativeProps & { label: string; outlined?: boolean } = $props();
  function activate(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    // Safari doesn't focus pointer-activated buttons. Let the dialog's own
    // focus scope remember this button for both pointer and keyboard users.
    event.currentTarget.focus({ preventScroll: true });
    onclick?.(event);
  }
</script>

<Button
  {...trigger}
  variant={outlined ? "neutral" : "unstyled"}
  size="control"
  aria-label={label}
  title={label}
  aria-haspopup="dialog"
  class={outlined
    ? `
      max-w-full wrap-anywhere
      [&&]:gap-1.5 [&&]:px-3 [&&]:whitespace-normal
    `
    : `
      inline-flex min-h-11 cursor-pointer items-center justify-center gap-1
      rounded-2xl px-0.5 text-sm font-medium whitespace-nowrap
      text-conversation-action tabular-nums
      hover:bg-sky-lighter
      focus-visible:outline-2 focus-visible:-outline-offset-2
      focus-visible:outline-primary-base
      contrast-more:text-ink-dark
      @max-[36rem]/action-bar:text-[0.8rem]
      @min-[36rem]/action-bar:px-3
    `}
  onclick={activate}
>
  {@render children()}
</Button>
