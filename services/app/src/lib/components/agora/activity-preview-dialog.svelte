<script lang="ts">
  import { replaceEqualDeep } from "@tanstack/svelte-query";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { resolve } from "$app/paths";
  import Icon from "$ui/shared/icon.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import type { SegmentedControlItem } from "$ui/shared/view-types.js";

  import {
    connectActivityPreviewFrame,
    type ConnectPreviewAnalysis,
  } from "./activity-preview-frame.js";
  import type { ActivityPreviewInput } from "./activity-preview-input.js";
  import type {
    PreviewPreparation,
    PreviewRetry,
  } from "./activity-preview-visit.svelte.js";
  import EditorDialog from "./editor-dialog.svelte";
  import PreviewExitLabel from "./preview-exit-label.svelte";

  let {
    open = $bindable(),
    opener,
    getInput,
    connectAnalysis,
    preparation,
    retryRefresh,
    dir,
  }: {
    getInput: () => ActivityPreviewInput | undefined;
    connectAnalysis?: ConnectPreviewAnalysis;
    preparation?: PreviewPreparation;
    retryRefresh?: PreviewRetry;
    dir: "ltr" | "rtl";
    open: boolean;
    opener: HTMLElement | null;
  } = $props();
  const desktopViewport = new MediaQuery(desktopMediaQueries.md);
  let preferMobile = $state(false);
  const mobile = $derived(!desktopViewport.current || preferMobile);
  let previous: ActivityPreviewInput | undefined;
  function snapshot(next: ActivityPreviewInput | undefined) {
    const shared = replaceEqualDeep(previous, next);
    previous =
      preparation?.kind === "refreshing" && shared !== previous
        ? undefined
        : shared;
    return previous;
  }
  const input = $derived(
    snapshot(
      open && (!preparation || preparation.kind === "refreshing")
        ? getInput()
        : undefined,
    ),
  );
  let connection = $state<"loading" | "ready" | "unavailable" | "retrying">(
    "loading",
  );
  const failure = $derived(
    preparation?.kind === "unavailable"
      ? preparation
      : input && (connection === "unavailable" || connection === "retrying")
        ? {
            message: m.activity_preview_connection_failed(),
            recovery: {
              label: m.activity_preview_reconnect(),
              loading: connection === "retrying",
              retry: (): void => {
                connection = "retrying";
              },
            },
          }
        : !input && retryRefresh
          ? {
              message: m.activity_preview_load_failed(),
              recovery: retryRefresh,
            }
          : undefined,
  );
  const refresh = $derived(
    input && connection === "ready" ? retryRefresh : undefined,
  );
  const id = $props.id();
  const exitId = `${id}-exit`;
  const refreshId = `${id}-refresh`;
  const retryId = `${id}-retry`;

  function preserveRetryFocus() {
    if (!open) return;
    if (
      (!refresh &&
        document.getElementById(refreshId)?.contains(document.activeElement)) ||
      (!failure?.recovery &&
        document.getElementById(retryId)?.contains(document.activeElement))
    )
      document
        .getElementById(exitId)
        ?.closest("button")
        ?.focus({ preventScroll: true });
  }
  $effect.pre(preserveRetryFocus);

  function connectFrame(frame: HTMLIFrameElement) {
    // Ready must not re-run the attachment and restart the handshake.
    if (untrack(() => connection) !== "retrying") connection = "loading";
    return connectActivityPreviewFrame({
      frame,
      connectAnalysis,
      getInput: () => $state.snapshot(input),
      exit: () => (open = false),
      ready: () => (connection = "ready"),
      unavailable: () => (connection = "unavailable"),
    });
  }
</script>

{#snippet toolbar()}
  <SegmentedControl
    label={m.activity_preview_title()}
    items={[
      {
        value: "desktop",
        label: m.activity_preview_desktop(),
        disabled: !desktopViewport.current,
      },
      { value: "mobile", label: m.activity_preview_mobile() },
    ]}
    value={mobile ? "mobile" : "desktop"}
    onchange={(value) => (preferMobile = value === "mobile")}
  >
    {#snippet itemContent(item: SegmentedControlItem)}
      <Icon name={item.value === "desktop" ? "desktop" : "mobile"} />
      <span class="max-md:sr-only">{item.label}</span>
    {/snippet}
  </SegmentedControl>
{/snippet}

{#snippet exit()}
  <PreviewExitLabel id={exitId} />
{/snippet}

<EditorDialog
  bind:open
  dirty={false}
  {dir}
  variant={{ toolbar, exit }}
  title={m.activity_preview_title()}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      previous = undefined;
      preferMobile = false;
      connection = "loading";
      if (opener?.isConnected) {
        event.preventDefault();
        opener.focus({ preventScroll: true });
      }
    },
  }}
>
  {#if open}
    {#if refresh}
      <div id={refreshId} class="flex items-center justify-center gap-2 p-2">
        <ReadRetry message={m.activity_preview_refresh_failed()} {...refresh} />
      </div>
    {/if}
    <div
      class={[
        "relative mx-auto w-full min-w-0 flex-1 bg-sky-off-white",
        mobile && "max-w-[390px] border-x border-sky-lighter",
      ]}
    >
      {#if input && connection !== "unavailable"}
        {#key input}
          <iframe
            {@attach connectFrame}
            src={localizeHref(resolve("/activity-preview"))}
            referrerpolicy="no-referrer"
            title={m.activity_preview_title()}
            inert={connection !== "ready"}
            class="absolute inset-0 size-full border-0"
          ></iframe>
        {/key}
      {/if}
      {#if !input || connection !== "ready"}
        <div class="absolute inset-0 bg-sky-off-white">
          {#if failure}
            <div id={retryId} class="grid justify-items-center gap-2 p-4">
              {#if failure.recovery}
                <ReadRetry message={failure.message} {...failure.recovery} />
              {:else}
                <p role="alert">{failure.message}</p>
              {/if}
            </div>
          {:else}
            <div class="flex justify-center p-4">
              <LoadingStatus
                label={m.participant_conversation_loading()}
                delayMs={200}
              />
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</EditorDialog>
