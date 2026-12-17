<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import Icon from "./icon.svelte";
  import type { ToastNotice } from "./toast.js";

  let {
    notice,
    onDismiss,
  }: { notice: ToastNotice; onDismiss: (id: string) => void } = $props();
  let hovered = $state(false);
  let focused = $state(false);
  let previousFocus: HTMLElement | undefined;

  // A replacement notice starts a fresh lifetime without remounting its button.
  function lifetime({ id, link, action }: ToastNotice) {
    let remaining = link || action ? 8000 : 4000;
    return () => {
      if (hovered || focused) return;
      const start = performance.now();
      const timer = window.setTimeout(() => {
        onDismiss(id);
      }, remaining);
      return () => {
        window.clearTimeout(timer);
        remaining -= performance.now() - start;
      };
    };
  }

  function rememberFocus(event: FocusEvent) {
    focused = true;
    if (
      event.relatedTarget instanceof HTMLElement &&
      event.target instanceof HTMLElement &&
      !event.target.closest("li")?.contains(event.relatedTarget)
    )
      previousFocus = event.relatedTarget;
  }

  function dismiss() {
    if (focused && previousFocus?.isConnected)
      previousFocus.focus({ preventScroll: true });
    onDismiss(notice.id);
  }
</script>

<li
  {@attach lifetime(notice)}
  class="
    pointer-events-auto flex shrink-0 items-center gap-1.5 rounded-lg border
    border-s-3 border-sky-lighter border-s-primary-base bg-sky-white py-3 ps-6
    pe-2.5 font-sans text-sm font-medium text-primary-dark shadow-md
  "
  onpointerenter={(event) => (hovered = event.pointerType !== "touch")}
  onpointerleave={() => (hovered = false)}
>
  {#if notice.kind === "success"}
    <Icon name="circle-check" size={16} />
  {:else if notice.kind === "error"}
    <span class="icon-[lucide--circle-alert] size-4 shrink-0" aria-hidden="true"
    ></span>
  {/if}
  <span class="min-w-0 flex-1 leading-normal wrap-anywhere"
    >{notice.message}
    {#if notice.link}
      <Button
        variant="unstyled"
        class="block underline underline-offset-2"
        href={notice.link.href}
        onfocus={rememberFocus}
        onblur={() => (focused = false)}
        onclick={() => {
          onDismiss(notice.id);
        }}>{notice.link.label}</Button
      >
    {:else if notice.action}
      {@const action = notice.action}
      <Button
        variant="unstyled"
        class="block min-h-7 cursor-pointer underline underline-offset-2"
        onfocus={rememberFocus}
        onblur={() => (focused = false)}
        onpointerdown={(event: PointerEvent) => {
          // Keep the originating popover open while activating the action.
          event.stopPropagation();
        }}
        onclick={() => {
          dismiss();
          action.onClick();
        }}>{action.label}</Button
      >
    {/if}</span
  >
  <Button
    variant="unstyled"
    aria-label={m.project_workspace_dismiss_notification()}
    class="
      grid size-7 shrink-0 cursor-pointer place-items-center rounded-md border-0
      bg-transparent p-0 text-ink-light
      hover:bg-sky-lightest hover:text-ink-dark
      focus-visible:text-ink-dark focus-visible:outline-2
      focus-visible:outline-offset-2 focus-visible:outline-primary-base
    "
    onfocus={rememberFocus}
    onblur={() => (focused = false)}
    onclick={dismiss}
  >
    <Icon name="close" size={16} />
  </Button>
</li>
