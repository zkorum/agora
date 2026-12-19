<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import { prefersReducedMotion } from "svelte/motion";
  import { fade } from "svelte/transition";

  import * as m from "#lib/paraglide/messages.js";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    type ProjectBannerGradient,
    projectBannerGradientClasses,
  } from "./project-banner.js";

  let {
    gradient,
    src,
    attachPreview,
    previewAlt,
    class: className,
  }: {
    gradient: ProjectBannerGradient | undefined;
    src?: string;
    attachPreview?: Attachment<HTMLImageElement>;
    previewAlt?: string;
    class?: string;
  } = $props();

  const backdrop = $derived(projectBannerGradientClasses[gradient ?? "sky"]);
  const source = $derived(attachPreview ?? src);
  const photo = $derived(source ? createPhoto(source) : undefined);
  const savedPreview = $derived(
    previewAlt && typeof photo?.source === "string" ? photo : undefined,
  );
  const duration = $derived(prefersReducedMotion.current ? 0 : 200);

  function createPhoto(source: string | Attachment<HTMLImageElement>) {
    let status = $state<"pending" | "loaded" | "failed" | "retrying">(
      "pending",
    );
    let element: HTMLImageElement | undefined;
    const observe: Attachment<HTMLImageElement> = (image) => {
      element = image;
      function reveal() {
        delete image.dataset.pending;
        status = "loaded";
      }
      function fail() {
        status = "failed";
      }

      // Leave a photo already painted by the server-rendered page untouched.
      if (image.complete && image.naturalWidth > 0) reveal();
      else {
        image.dataset.pending = "";
        if (image.complete) fail();
      }
      image.addEventListener("load", reveal);
      image.addEventListener("error", fail);
      return () => {
        element = undefined;
        image.removeEventListener("load", reveal);
        image.removeEventListener("error", fail);
      };
    };

    return {
      source,
      observe,
      get status() {
        return status;
      },
      retry: () => {
        if (!element || typeof source !== "string" || status !== "failed")
          return;
        status = "retrying";
        element.src = source;
      },
    };
  }
</script>

<div
  class={["relative overflow-hidden", backdrop, className]}
  aria-hidden={!previewAlt}
>
  {#key backdrop}
    <div class={["absolute inset-0", backdrop]} transition:fade={{ duration }}
    ></div>
  {/key}
  {#each photo ? [photo] : [] as item (item)}
    <img
      class="
        absolute inset-0 size-full object-cover
        data-pending:invisible data-pending:opacity-0
        motion-safe:transition-opacity motion-safe:duration-200
      "
      alt={previewAlt ?? ""}
      src={typeof item.source === "string" ? item.source : undefined}
      {@attach typeof item.source === "function" ? item.source : undefined}
      {@attach item.observe}
      out:fade={{ duration }}
    />
  {/each}
  {#if savedPreview && savedPreview.status !== "loaded"}
    {#if savedPreview.status === "pending"}
      <div
        class="absolute inset-0 bg-sky-white"
        role="progressbar"
        aria-label={previewAlt}
      >
        <Skeleton class="size-full" />
      </div>
    {:else}
      <div class="absolute inset-0 bg-sky-lighter"></div>
    {/if}
  {/if}
</div>
{#if savedPreview?.status === "failed" || savedPreview?.status === "retrying"}
  <ReadRetry
    message={m.project_banner_read_failed()}
    loading={savedPreview.status === "retrying"}
    retry={savedPreview.retry}
  />
{/if}
