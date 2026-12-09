<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";

  let {
    title,
    coverImageSrc,
    badges,
    titleAction,
    titleRegionAttachment,
  }: {
    title: string;
    coverImageSrc: string | undefined;
    badges?: Snippet;
    titleAction?: Snippet;
    titleRegionAttachment?: Attachment<HTMLElement>;
  } = $props();
</script>

<div
  {@attach titleRegionAttachment}
  class="@container grid min-w-0 grid-cols-1 gap-4"
>
  <div
    aria-hidden="true"
    class="
      relative aspect-878/170 min-h-20 w-full min-w-0 overflow-hidden rounded-md
      gradient-border-light
    "
  >
    {#if coverImageSrc}<img
        src={coverImageSrc}
        alt=""
        class="absolute inset-0 size-full object-cover"
      />{/if}
  </div>
  <div class="grid min-w-0 gap-2">
    {@render badges?.()}
    <div class="flex min-w-0 items-start gap-3">
      <h1
        dir="auto"
        class="
          min-w-0 flex-1 self-center text-title-sm font-bold wrap-anywhere
          text-ink-darker
          @min-[37rem]:text-title-md
        ">{title}</h1
      >
      {@render titleAction?.()}
    </div>
  </div>
</div>
