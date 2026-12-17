<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import ContextualHelpButton from "./contextual-help-button.svelte";
  import Dialog from "./dialog.svelte";
  import { getDialogViews } from "./dialog-views.js";
  import type { DialogProps } from "./view-types.js";

  let {
    open = $bindable(false),
    title,
    description,
    dir,
    disabled = false,
    showMobileTriggerLabel = false,
    contextual = false,
    presentation = { kind: "standard" },
    children,
  }: Pick<DialogProps, "title" | "description" | "dir"> & {
    children: Snippet;
    open?: boolean;
    disabled?: boolean;
    showMobileTriggerLabel?: boolean;
    contextual?: boolean;
    presentation?:
      | { kind: "standard" | "index" }
      | { kind: "preview"; back: Snippet; onback: () => void };
  } = $props();
  const showHelp = getDialogViews();
  const dialogId = $props.id();
  let trigger = $state.raw<HTMLElement | null>(null);
  let contentRef = $state.raw<HTMLElement | null>(null);
  const triggerProps = $derived({
    disabled,
    "aria-haspopup": showHelp ? undefined : ("dialog" as const),
    "aria-expanded": open,
    "aria-controls": open ? dialogId : undefined,
    onclick: () => (open = true),
  });

  async function restoreTrigger() {
    await tick();
    if (trigger?.isConnected && !disabled)
      trigger.focus({ preventScroll: true });
  }

  function registerPage() {
    if (!showHelp || !open) return;
    const hide = showHelp({
      id: dialogId,
      get title() {
        return title;
      },
      get description() {
        return description;
      },
      body,
      reopen() {
        if (!disabled) open = true;
      },
      exit(resume) {
        resume();
        open = false;
      },
      get back() {
        return presentation.kind === "preview" ? presentation.back : undefined;
      },
      get footer() {
        return presentation.kind === "standard" ? done : undefined;
      },
      dismiss() {
        if (presentation.kind === "preview") presentation.onback();
        else open = false;
      },
    });
    return () => {
      hide();
      void restoreTrigger();
    };
  }
  $effect(registerPage);
</script>

{#snippet body()}
  {#if contextual}
    <div
      class="grid min-w-0 gap-3 text-base/relaxed wrap-anywhere text-ink-base"
    >
      {@render children()}
    </div>
  {:else}
    {@render children()}
  {/if}
{/snippet}

{#snippet done()}
  <Button
    variant="solid"
    size="control"
    class="min-h-11 max-w-full min-w-0 wrap-anywhere whitespace-normal"
    onclick={() => (open = false)}
  >
    {m.help_dialog_done()}
  </Button>
{/snippet}

{#if contextual}
  <ContextualHelpButton
    {...triggerProps}
    bind:ref={trigger}
    class="ms-auto"
    topic={title}
  />
{:else}
  <Button
    {...triggerProps}
    variant="unstyled"
    class={[
      `
        ms-auto inline-flex min-h-11 max-w-full cursor-pointer items-center
        justify-center gap-1.5 rounded-lg bg-primary-lightest px-2.5 py-1.5
        text-start text-sm font-medium wrap-anywhere text-primary-dark
        hover:bg-primary-lighter
        focus-visible:outline-2 focus-visible:-outline-offset-2
        focus-visible:outline-primary-base
        disabled:cursor-not-allowed disabled:opacity-60
      `,
      !showMobileTriggerLabel && "max-sm:size-11 max-sm:p-0",
    ]}
    title={m.project_workspace_help_choose()}
    bind:ref={trigger}
  >
    <span class="icon-[lucide--circle-help] size-4 shrink-0" aria-hidden="true"
    ></span><span class={showMobileTriggerLabel ? undefined : "max-sm:sr-only"}
      >{m.project_workspace_help_choose()}</span
    >
  </Button>
{/if}
{#if !showHelp}
  <Dialog
    variant={presentation.kind === "preview" ? "preview" : "help"}
    wide={!contextual && presentation.kind === "standard"}
    backAction={presentation.kind === "preview" ? presentation.back : undefined}
    footer={presentation.kind === "standard" ? done : undefined}
    {title}
    {description}
    {dir}
    footerInset="action"
    bind:open
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      id: dialogId,
      onEscapeKeydown(event: KeyboardEvent) {
        if (presentation.kind !== "preview") return;
        event.preventDefault();
        presentation.onback();
      },
      onCloseAutoFocus: (event: Event) => {
        if (trigger?.isConnected && !disabled) {
          event.preventDefault();
          trigger.focus({ preventScroll: true });
        }
      },
      onOpenAutoFocus: (event: Event) => {
        if (!contentRef) return;
        event.preventDefault();
        contentRef.focus({ preventScroll: true });
      },
    }}
    bind:contentRef
  >
    {#if open}{@render body()}{/if}
  </Dialog>
{/if}
