<script lang="ts">
  import { onDestroy } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import Dialog from "./dialog.svelte";
  import Field from "./field.svelte";

  let { url, label }: { url: string; label: string } = $props();

  let trigger = $state.raw<HTMLElement | null>(null);
  let manualLabel = $state.raw<HTMLElement | null>(null);
  let open = $state<boolean>();
  let pending = $state(false);
  let copiedUrl = $state<string>();
  const copied = $derived(copiedUrl === url);
  let reset: ReturnType<typeof setTimeout> | undefined;

  onDestroy(() => {
    clearTimeout(reset);
  });

  async function copy() {
    if (pending) return;
    const link = url;
    pending = true;
    clearTimeout(reset);
    copiedUrl = undefined;
    try {
      await navigator.clipboard.writeText(link);
      if (!trigger?.isConnected || link !== url) return;
      copiedUrl = link;
      reset = setTimeout(() => {
        copiedUrl = undefined;
      }, 2000);
    } catch {
      if (trigger?.isConnected && link === url) open = true;
    } finally {
      pending = false;
    }
  }
</script>

<Button
  variant="quiet"
  size="icon"
  title={label}
  aria-label={label}
  bind:ref={trigger}
  loading={pending}
  onclick={copy}
>
  {#if copied}
    <span
      class="icon-[lucide--check] size-4 text-primary-base"
      aria-hidden="true"
    ></span>
  {:else}
    <span class="icon-[lucide--link] size-4 text-ink-base" aria-hidden="true"
    ></span>
  {/if}
</Button>
<span class="sr-only" aria-live="polite">
  {copied ? m.participant_share_copied() : ""}
</span>

{#if open !== undefined}
  <Dialog
    bind:open
    title={label}
    contentProps={{
      onOpenAutoFocus(event: Event) {
        if (manualLabel instanceof HTMLLabelElement && manualLabel.control) {
          event.preventDefault();
          manualLabel.control.focus();
        }
      },
      onCloseAutoFocus(event: Event) {
        open = undefined;
        if (trigger?.isConnected) {
          event.preventDefault();
          trigger.focus({ preventScroll: true });
        }
      },
    }}
  >
    <Field
      label={m.participant_share_copy_fallback()}
      value={url}
      readonly
      bind:labelRef={manualLabel}
      inputProps={{
        dir: "ltr",
        onfocus: (event: FocusEvent & { currentTarget: HTMLInputElement }) => {
          event.currentTarget.select();
        },
      }}
    />
  </Dialog>
{/if}
