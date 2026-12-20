<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { observePinnedHeight } from "$ui/shared/observe-pinned-height.js";

  import type { ParticipationFooterAction } from "./view-types.js";

  let {
    action,
    leading,
    secondary,
    pinnedHeight = $bindable(0),
  }: {
    action: ParticipationFooterAction;
    leading?: Snippet;
    secondary?: Snippet;
    pinnedHeight?: number;
  } = $props();
  const statusId = $props.id();
  const observePinning = observePinnedHeight(
    (height) => (pinnedHeight = height),
  );

  async function activate(event: MouseEvent & { currentTarget: HTMLElement }) {
    if (action.kind !== "button" || !action.activate) return;
    const trigger = event.currentTarget;
    action.activate(trigger);
    // Completing a practice example replaces its button with a status. An
    // ordinary submission (including the survey gate) manages its own focus.
    await tick();
    if (!trigger.isConnected)
      document.getElementById(statusId)?.focus({ preventScroll: true });
  }
</script>

<footer
  {@attach observePinning}
  class={[
    `
      -mx-(--participation-footer-gutter,0px) mt-6 flex flex-wrap items-center
      justify-end gap-3 border-t border-sky-lighter bg-sky-white
      px-(--participation-footer-gutter,0.75rem) pt-2
      pb-[max(8px,env(safe-area-inset-bottom,0px))]
      @2xl:gap-5 @2xl:pt-6 @2xl:pb-[max(24px,env(safe-area-inset-bottom,0px))]
    `,
    pinnedHeight > 0 &&
      `
        @min-[15rem]:sticky @min-[15rem]:bottom-0 @min-[15rem]:z-1
        @min-[15rem]:shadow-[0_-4px_12px_-4px_#211a3326]
      `,
  ]}
>
  {#if action.kind === "complete"}
    <div
      id={statusId}
      role="status"
      tabindex="-1"
      aria-labelledby={`${statusId}-title`}
      aria-describedby={`${statusId}-description`}
      class="min-w-0 flex-1 basis-44 rounded-sm wrap-anywhere"
    >
      <h3
        id={`${statusId}-title`}
        class="flex items-center gap-2 font-semibold text-primary-dark"
      >
        <Icon name="circle-check" size={18} />{action.completion.title}
      </h3>
      <p id={`${statusId}-description`} class="mt-1 text-sm text-ink-light"
        >{action.completion.description}</p
      >
    </div>
    {#if action.completion.action}
      <Button
        variant="solid"
        size="control"
        class="
          max-w-full
          compact-ballot:min-h-11
        "
        onclick={action.completion.action.onclick}
      >
        <span class="min-w-0 wrap-anywhere whitespace-normal"
          >{action.completion.action.label}</span
        >
      </Button>
    {/if}
  {:else}
    {#if leading}
      <div class="min-w-0 flex-1 basis-40">{@render leading()}</div>
    {/if}
    {@render secondary?.()}
    <Button
      data-participation-submit
      loading={action.kind === "submit" && action.loading}
      type={action.kind === "submit" ? "submit" : "button"}
      variant="solid"
      size="control"
      class="
        max-w-full
        compact-ballot:min-h-11
      "
      disabled={action.kind === "submit" ? action.disabled : !action.activate}
      onclick={action.kind === "button" ? activate : undefined}
      ><span class="min-w-0 wrap-anywhere whitespace-normal"
        >{action.label}</span
      ></Button
    >
  {/if}
</footer>
