<script module lang="ts">
  let latestCopyAttempt = 0;
</script>

<script lang="ts">
  import { onDestroy } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import Dialog from "./dialog.svelte";
  import Field from "./field.svelte";
  import { showSuccessToast } from "./toast.js";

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
    const attempt = ++latestCopyAttempt;
    const link = url;
    const canShowResult = () =>
      attempt === latestCopyAttempt &&
      link === url &&
      trigger?.isConnected &&
      !trigger.closest("details:not([open])");

    pending = true;
    clearTimeout(reset);
    copiedUrl = undefined;
    try {
      await navigator.clipboard.writeText(link);
      if (!canShowResult()) return;
      copiedUrl = link;
      showSuccessToast({
        id: "clipboard-copy",
        message: m.participant_share_copied(),
      });
      reset = setTimeout(() => {
        copiedUrl = undefined;
      }, 2000);
    } catch {
      if (canShowResult()) open = true;
    } finally {
      pending = false;
    }
  }
</script>

<Button
  variant="ghost"
  size="icon"
  class="
    max-w-full
    hover:text-primary-dark
    active:bg-primary-base/15 active:text-primary-dark
    @3xs:size-auto @3xs:min-h-10 @3xs:gap-1.5 @3xs:whitespace-normal
  "
  title={label}
  aria-label={label}
  bind:ref={trigger}
  loading={pending}
  onclick={copy}
>
  {#if copied}
    <span class="icon-[lucide--check] size-4 shrink-0" aria-hidden="true"
    ></span>
  {:else}
    <span class="icon-[lucide--link] size-4 shrink-0" aria-hidden="true"></span>
  {/if}
  <span
    class="
      hidden min-w-0 text-start wrap-anywhere
      @3xs:inline
    ">{m.project_workspace_copy_link()}</span
  >
</Button>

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
