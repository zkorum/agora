<script lang="ts">
  import { replaceEqualDeep } from "@tanstack/svelte-query";
  import { MediaQuery } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { resolve } from "$app/paths";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import Spinner from "$ui/shared/spinner.svelte";
  import type { SegmentedControlItem } from "$ui/shared/view-types.js";

  import { connectActivityPreviewFrame } from "./activity-preview-frame.js";
  import type { ActivityPreviewInput } from "./activity-preview-input.js";
  import EditorDialog from "./editor-dialog.svelte";

  let {
    open = $bindable(),
    opener,
    getInput,
    preparation,
    retryRefresh,
    dir,
  }: {
    getInput: () => ActivityPreviewInput | undefined;
    preparation?:
      | { kind: "loading" }
      | { kind: "unavailable"; message: string; retry?: () => void };
    retryRefresh?: () => void;
    dir: "ltr" | "rtl";
    open: boolean;
    opener: HTMLElement | null;
  } = $props();
  const desktopViewport = new MediaQuery(desktopMediaQueries.md);
  let preferMobile = $state(false);
  const mobile = $derived(!desktopViewport.current || preferMobile);
  // Editors re-project ordinary objects after background reads. Only a
  // participant-visible change should remount the isolated practice session.
  let previous: ActivityPreviewInput | undefined;
  function snapshot(next: ActivityPreviewInput | undefined) {
    previous = replaceEqualDeep(previous, next);
    return previous;
  }
  const input = $derived(
    snapshot(open && !preparation ? getInput() : undefined),
  );
  let connection = $state<"loading" | "ready" | "unavailable">("loading");
  const failure = $derived(
    preparation?.kind === "unavailable"
      ? preparation
      : !preparation && connection === "unavailable"
        ? {
            message: m.authoring_action_failed(),
            retry: (): void => {
              connection = "loading";
            },
          }
        : undefined,
  );

  function connectFrame(frame: HTMLIFrameElement) {
    connection = "loading";
    return connectActivityPreviewFrame({
      frame,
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
  <Icon name="eye" />{m.activity_preview_exit()}
{/snippet}

<EditorDialog
  bind:open
  dirty={false}
  {dir}
  variant={{ toolbar, exit }}
  title={m.activity_preview_title()}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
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
    {#if retryRefresh}
      <div class="flex items-center justify-center gap-2 p-2">
        <p role="status">{m.authoring_action_failed()}</p>
        <Button variant="neutral" onclick={retryRefresh}
          >{m.auth_retry()}</Button
        >
      </div>
    {/if}
    <div
      class={[
        "relative mx-auto w-full min-w-0 flex-1 bg-sky-off-white",
        mobile && "max-w-[390px] border-x border-sky-lighter",
      ]}
    >
      {#if !preparation && connection !== "unavailable"}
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
      {#if preparation !== undefined || connection !== "ready"}
        <div class="absolute inset-0 bg-sky-off-white">
          {#if failure}
            <div class="grid justify-items-center gap-2 p-4">
              <p role="alert">{failure.message}</p>
              {#if failure.retry}
                <Button variant="neutral" onclick={failure.retry}
                  >{m.auth_retry()}</Button
                >
              {/if}
            </div>
          {:else}
            <div
              role="progressbar"
              aria-label={m.activity_preview_title()}
              class="flex justify-center p-4"><Spinner /></div
            >
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</EditorDialog>
