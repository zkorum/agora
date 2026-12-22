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
    title,
    open,
    variant,
    onclose,
    onqr,
    onqrpending,
    onembed,
  }: {
    url: string | undefined;
    title?: string;
    open: boolean;
    onclose: () => void;
  } & (
    | {
        variant: "participant" | "workspace";
        onqr: () => void;
        onqrpending?: () => void;
        onembed?: () => void;
      }
    | {
        variant: "card" | "qr";
        onqr?: never;
        onqrpending?: never;
        onembed?: never;
      }
  ) = $props();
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
  let afterClose: (() => void) | undefined;
  onDestroy(() => {
    actionState = "closed";
    // The trigger regains focus before the menu finishes sliding away.
    // Wait for its content to unmount so two surfaces never overlap.
    if (!open) afterClose?.();
  });

  function handoff({
    show,
    pending,
  }: {
    show: () => void;
    pending?: () => void;
  }) {
    return () => {
      if (!open || !url) return;
      afterClose = show;
      pending?.();
      onclose();
    };
  }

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
      message:
        variant === "card"
          ? m.project_conversation_actions_copied()
          : m.participant_share_copied(),
    });
    if (variant !== "qr") onclose();
  }
  async function share() {
    if (!open || !nativeData) return;
    const request = Symbol();
    actionState = request;
    try {
      await navigator.share({
        ...nativeData,
        title: title ?? (document.title || m.brand_name()),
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
  function setQrOpen(next: boolean) {
    if (!next) onclose();
  }
  const actions = $derived([
    {
      id: "copy",
      icon: variant === "card" ? "icon-[lucide--link]" : "icon-[lucide--copy]",
      label:
        variant === "card"
          ? m.project_conversation_actions_copy()
          : m.project_workspace_copy_link(),
      run: copy,
    },
    ...(onqr
      ? [
          {
            id: "qr",
            icon: "icon-[lucide--qr-code]",
            label: m.project_workspace_show_qr_code(),
            run: handoff({ show: onqr, pending: onqrpending }),
          },
        ]
      : []),
    ...(onembed
      ? [
          {
            id: "embed",
            icon: "icon-[lucide--code-xml]",
            label: m.embed_activity(),
            run: handoff({ show: onembed }),
          },
        ]
      : []),
    ...(variant !== "card" && (nativeData || !url)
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

{#if variant !== "qr"}
  {#each actions as action (action.id)}
    <Button
      variant="quiet"
      size="control"
      class={[
        "w-full justify-start text-start",
        variant !== "card" && "whitespace-normal",
        variant === "workspace"
          ? "min-h-10 px-2"
          : variant === "card"
            ? `
              min-h-11 gap-3 text-ink-dark
              [&&]:px-3 [&&]:whitespace-normal
            `
            : "min-h-12 gap-3 px-2",
        !url && "disabled:text-ink-light disabled:opacity-100",
      ]}
      disabled={!url}
      aria-haspopup={action.id === "qr" || action.id === "embed"
        ? "dialog"
        : undefined}
      onclick={action.run}
    >
      <span
        class={[
          "grid flex-none place-items-center",
          variant !== "card" && "text-ink-light",
          variant === "participant" && "size-7",
        ]}
        aria-hidden="true"
        ><span class={[action.icon, variant === "card" ? "size-4" : "size-5"]}
        ></span></span
      >
      <span class={[variant === "participant" && "text-ink-base"]}
        >{action.label}</span
      >
    </Button>
  {/each}
  {@render manualCopy()}
  {#if actionState === "failed"}
    <p role="alert" class="p-2 text-sm text-red-darkest"
      >{m.participant_share_failed()}</p
    >
  {/if}
{:else}
  <Dialog
    bind:open={() => open, setQrOpen}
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
          grid aspect-square w-full max-w-[calc(var(--viewport-height)*0.58)]
          place-items-center justify-self-center rounded-2xl border
          border-sky-lighter bg-white shadow-sm
        "
      >
        {#if open && url}
          {#await encodeQr(url)}
            <span role="progressbar" aria-label={m.participant_share_qr_title()}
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
