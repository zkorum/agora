<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import * as m from "#lib/paraglide/messages.js";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import ExpansionToggle from "$ui/shared/expansion-toggle.svelte";

  import type { ProjectBannerGradient } from "./project-banner.js";
  import ProjectBanner from "./project-banner.svelte";

  let {
    title,
    coverImageSrc,
    bannerGradient,
    showCover = true,
    badges,
    compact = false,
    details,
    expanded = $bindable(false),
    titleAction,
    titleRegionAttachment,
  }: {
    title: string;
    coverImageSrc: string | undefined;
    bannerGradient: ProjectBannerGradient | undefined;
    showCover?: boolean;
    badges?: Snippet;
    compact?: boolean;
    details?: Snippet;
    expanded?: boolean;
    titleAction?: Snippet;
    titleRegionAttachment?: Attachment<HTMLElement>;
  } = $props();
  const detailsId = $props.id();
</script>

{#snippet compactTitle()}
  <h1
    dir="auto"
    class={[
      "text-lg/snug font-semibold wrap-anywhere text-ink-darker",
      details && !expanded && "line-clamp-2",
    ]}>{title}</h1
  >
{/snippet}

<div
  {@attach titleRegionAttachment}
  class="@container grid min-w-0 grid-cols-1 gap-4"
>
  {#if showCover}
    <ProjectBanner
      class={`
        w-full min-w-0 rounded-md
        ${coverImageSrc ? `aspect-project-banner` : `aspect-878/170 min-h-20`}
      `}
      gradient={bannerGradient}
      src={coverImageSrc}
    />
  {/if}
  <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
    {#if badges}
      <div
        class="
          flex min-w-0 wrap-anywhere
          [&>span]:whitespace-normal
        "
      >
        {@render badges()}
      </div>
    {/if}
    {#if titleAction}
      <div
        class={[
          `
            ms-auto flex max-w-full flex-wrap items-center justify-end gap-1
            empty:hidden
          `,
          !badges &&
            `
              @max-[37rem]:grow @max-[37rem]:justify-start
              @min-[37rem]:self-start
            `,
        ]}
      >
        {@render titleAction()}
      </div>
    {/if}
    {#if compact}
      <div class="min-w-0 basis-full">
        {#if details}
          <div id={detailsId}>
            {@render compactTitle()}
            {#if expanded}
              <div class="mt-1">{@render details()}</div>
            {/if}
          </div>
          <ExpansionToggle
            contentId={detailsId}
            label={expanded ? m.common_see_less() : m.common_see_more()}
            bind:expanded
          />
        {:else}
          <ExpandableText lines={2} bind:expanded>
            {@render compactTitle()}
          </ExpandableText>
        {/if}
      </div>
    {:else}
      <h1
        dir="auto"
        class={[
          `
            min-w-0 basis-full text-title-xs font-semibold wrap-anywhere
            text-ink-darker
            @min-[37rem]:text-title-md @min-[37rem]:font-bold
          `,
          !badges &&
            `@min-[37rem]:order-first @min-[37rem]:grow @min-[37rem]:basis-44`,
        ]}>{title}</h1
      >
    {/if}
  </div>
</div>
