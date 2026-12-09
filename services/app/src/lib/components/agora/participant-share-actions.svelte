<script lang="ts">
  import { onDestroy, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import Spinner from "$ui/shared/spinner.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  let {
    url,
    open,
    variant,
    onclose,
  }: {
    url: string | undefined;
    open: boolean;
    variant: "participant" | "workspace" | "project-card";
    onclose: () => void;
  } = $props();
  const nativeData = $derived.by(() => {
    if (!browser || !url || typeof navigator.share !== "function")
      return undefined;
    const data = { url };
    return typeof navigator.canShare !== "function" || navigator.canShare(data)
      ? data
      : undefined;
  });
  // A symbol identifies one pending platform request. Closing the menu resets
  // its state immediately, even while Bits retains the content to animate out.
  let actionState = $derived<"closed" | "ready" | "manual" | "failed" | symbol>(
    open ? "ready" : "closed",
  );
  let manualLabel = $state.raw<HTMLElement | null>(null);
  let qrOpen = $state(false);
  onDestroy(() => {
    actionState = "closed";
  });

  async function copy() {
    if (!open || !url) return;
    const request = Symbol();
    actionState = request;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      if (actionState !== request) return;
      actionState = "manual";
      await tick();
      if (manualLabel instanceof HTMLLabelElement) manualLabel.control?.focus();
      return;
    }
    if (actionState !== request) return;
    actionState = "ready";
    showSuccessToast({
      id: "clipboard-copy",
      message: m.participant_share_copied(),
    });
    if (!qrOpen) onclose();
  }
  async function share() {
    if (!open || !nativeData) return;
    const request = Symbol();
    actionState = request;
    try {
      // The routed page sets its title from the record on screen, including
      // forwarded previews. Don't look up a same-slug workspace record.
      await navigator.share({
        ...nativeData,
        title: document.title || m.brand_name(),
      });
    } catch (error) {
      if (actionState !== request) return;
      if (!(error instanceof Error && error.name === "AbortError")) {
        actionState = "failed";
        return;
      }
    }
    if (actionState === request) onclose();
  }
  async function encodeQr(link: string) {
    const { default: QRCode } = await import("qrcode");
    const svg = await QRCode.toString(link, { type: "svg", margin: 4 });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  function showQr(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    if (!open || !url) return;
    // Safari doesn't focus tapped buttons. Give the dialog a return target.
    event.currentTarget.focus({ preventScroll: true });
    setQrOpen(true);
  }
  function setQrOpen(open: boolean) {
    actionState = "ready";
    qrOpen = open;
  }
  const actions = $derived([
    {
      id: "copy",
      icon: "icon-[lucide--copy]",
      label:
        variant === "project-card"
          ? m.project_conversation_actions_copy()
          : m.project_workspace_copy_link(),
      run: copy,
    },
    ...(variant !== "project-card"
      ? [
          {
            id: "qr",
            icon: "icon-[lucide--qr-code]",
            label: m.project_workspace_show_qr_code(),
            run: showQr,
          },
        ]
      : []),
    ...(variant !== "project-card" && (nativeData || !url)
      ? [
          {
            id: "native",
            icon: "icon-[lucide--share-2]",
            label: m.project_workspace_share_via(),
            run: share,
          },
        ]
      : []),
  ]);
</script>

{#snippet manualCopy()}
  {#if url && actionState === "manual"}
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
  {/if}
{/snippet}

{#each actions as action (action.id)}
  <Button
    variant="quiet"
    size="control"
    class={[
      "w-full justify-start gap-3 text-start whitespace-normal",
      variant === "project-card"
        ? "min-h-11 px-3"
        : variant === "workspace"
          ? "min-h-[34px] px-1 py-0.5"
          : "min-h-12 px-2",
      !url && "disabled:text-ink-light disabled:opacity-100",
    ]}
    disabled={!url}
    aria-haspopup={action.id === "qr" ? "dialog" : undefined}
    aria-expanded={action.id === "qr" ? qrOpen : undefined}
    onclick={action.run}
  >
    <span
      class={[
        "grid flex-none place-items-center",
        variant !== "project-card" && "size-7",
        variant === "workspace"
          ? "rounded-md bg-sky-lightest"
          : "text-ink-light",
      ]}
      aria-hidden="true"
      ><span
        class={[action.icon, variant === "project-card" ? "size-4" : "size-5"]}
      ></span></span
    >
    <span class={[variant === "participant" && "text-ink-base"]}
      >{action.label}</span
    >
  </Button>
{/each}
{#if !qrOpen}
  {@render manualCopy()}
{/if}
{#if actionState === "failed"}
  <p role="alert" class="p-2 text-sm text-red-darkest"
    >{m.participant_share_failed()}</p
  >
{/if}

{#if variant !== "project-card"}
  <Dialog
    bind:open={() => qrOpen, setQrOpen}
    variant="help"
    title={m.participant_share_qr_title()}
    description={m.participant_share_qr_description()}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{
      class: "bg-linear-to-br from-primary-lightest to-sky-lightest",
    }}
  >
    <div
      class="
        mx-auto grid w-full max-w-104 grid-cols-1 gap-4 p-1
        sm:gap-6
      "
    >
      <div
        class="
          grid aspect-square w-full max-w-[58dvh] place-items-center
          justify-self-center rounded-2xl border border-sky-lighter bg-white
          shadow-sm
        "
      >
        {#if qrOpen && url}
          {#await encodeQr(url)}
            <span role="status" aria-label={m.selector_loading()}
              ><Spinner /></span
            >
          {:then image}
            <img
              src={image}
              alt={m.participant_share_qr_title()}
              width="416"
              height="416"
              class="size-full rounded-[inherit]"
            />
          {:catch}
            <p role="alert" class="p-4 text-center text-sm text-red-darkest"
              >{m.participant_share_qr_failed()}</p
            >
          {/await}
        {/if}
      </div>
      <Button
        size="control"
        class="
          min-h-11 max-w-full justify-self-center px-5 py-2 wrap-anywhere
          whitespace-normal
        "
        onclick={copy}
      >
        <span class="icon-[lucide--copy] size-5 shrink-0" aria-hidden="true"
        ></span>
        {m.project_workspace_copy_link()}
      </Button>
      {@render manualCopy()}
    </div>
  </Dialog>
{/if}
