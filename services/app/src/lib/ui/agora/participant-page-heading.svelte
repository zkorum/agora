<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";

  let {
    title,
    coverImageSrc,
    showCover = true,
    badges,
    titleAction,
    titleRegionAttachment,
  }: {
    title: string;
    coverImageSrc: string | undefined;
    showCover?: boolean;
    badges?: Snippet;
    titleAction?: Snippet;
    titleRegionAttachment?: Attachment<HTMLElement>;
  } = $props();
</script>

<div
  {@attach titleRegionAttachment}
  class="@container grid min-w-0 grid-cols-1 gap-4"
>
  {#if showCover}
    <div
      aria-hidden="true"
      class="
        relative aspect-878/170 min-h-20 w-full min-w-0 overflow-hidden
        rounded-md gradient-border-light
      "
    >
      {#if coverImageSrc}<img
          src={coverImageSrc}
          alt=""
          class="absolute inset-0 size-full object-cover"
        />{/if}
    </div>
  {/if}
  <div class="grid min-w-0 gap-2">
    {@render badges?.()}
    <div class="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1">
      <h1
        dir="auto"
        class="
          min-w-0 flex-1 basis-44 self-center text-title-sm font-bold
          wrap-anywhere text-ink-darker
          @min-[37rem]:text-title-md
        ">{title}</h1
      >
      {#if titleAction}
        <div
          class="
            ms-auto flex max-w-full flex-wrap items-center justify-end gap-1
            empty:hidden
          "
        >
          {@render titleAction()}
        </div>
      {/if}
    </div>
  </div>
</div>
