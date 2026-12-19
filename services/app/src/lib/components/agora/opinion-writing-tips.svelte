<script lang="ts">
  import { onDestroy } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import { getDialogViews } from "$ui/shared/dialog-views.js";

  import { rememberWritingPosition } from "./opinion-writing-screen.js";

  let {
    dismiss = $bindable(),
    disabled,
    onreturn,
  }: {
    dismiss: (() => void) | undefined;
    disabled: boolean;
    onreturn: () => void;
  } = $props();

  const register = getEditorRegistration();
  const showHelp = getDialogViews();
  const id = $props.id();
  let backButton = $state.raw<HTMLButtonElement | null>(null);
  let hide: (() => void) | undefined;

  function clear() {
    hide?.();
    hide = undefined;
    dismiss = undefined;
  }
  onDestroy(clear);

  function show(event: MouseEvent) {
    const trigger = event.currentTarget;
    if (!showHelp || !(trigger instanceof HTMLElement)) return;
    const restore = rememberWritingPosition(trigger);
    dismiss = clear;
    hide = showHelp({
      id,
      title: m.opinion_writing_tips(),
      back,
      body,
      dismiss,
      restore(event) {
        event.preventDefault();
        void restore(onreturn);
      },
    });
  }

  function showTips() {
    backButton?.focus({ preventScroll: true });
    // Consume a guarded Back here, without replaying it past the editor.
    return register?.({
      needsDecision: () => true,
      requestClose: () => dismiss?.(),
    });
  }
</script>

<Button
  variant="ghost"
  size="sm"
  class="min-h-11 gap-1.5 px-2"
  disabled={disabled || !showHelp}
  onclick={show}
>
  <span aria-hidden="true" class="icon-[lucide--circle-help] size-4 shrink-0"
  ></span>{m.opinion_writing_tips_short()}
</Button>

{#snippet back()}
  <DialogBackButton
    bind:ref={backButton}
    label={m.opinion_back_to_statement()}
    onclick={() => dismiss?.()}
  />
{/snippet}

{#snippet body()}
  <div {@attach showTips} class="grid gap-3 text-base/normal text-ink-dark">
    <p>{m.opinion_writing_tip()}</p>
    <p>{m.opinion_writing_split_example()}</p>
    <p class="rounded-lg bg-primary-lightest px-3 py-2 text-primary-dark">
      {m.opinion_writing_example()}
    </p>
  </div>
{/snippet}
