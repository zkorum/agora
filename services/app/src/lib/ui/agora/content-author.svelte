<script lang="ts">
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    type ContentAuthor,
    contentAuthorInitials,
    contentAuthorName,
  } from "$logic/agora/content-author.js";
  import {
    formatExactTime,
    formatRelativeTime,
  } from "$logic/shared/relative-time.js";
  import HighlightedText from "$ui/shared/highlighted-text.svelte";

  import { contentAuthorClock } from "./content-author-clock.js";
  import ContentAvatar from "./content-avatar.svelte";

  let {
    author,
    search,
    deletedAccount = false,
    compactBallot = false,
  }: {
    author: ContentAuthor;
    search?: string;
    deletedAccount?: boolean;
    compactBallot?: boolean;
  } = $props();

  const locale = $derived(getLocale());
  const timestamp = $derived(author.timestamp);
</script>

<span
  class={[
    "inline-flex max-w-full min-w-0 items-center gap-2.5",
    compactBallot && "compact-ballot:gap-2",
  ]}
>
  <ContentAvatar
    seed={author.username}
    imageUrl={author.imageUrl}
    {compactBallot}
  >
    {#if deletedAccount}
      <span
        class={[
          "icon-[lucide--user-round-x] size-5",
          compactBallot && "compact-ballot:size-4",
        ]}
      ></span>
    {:else}
      {contentAuthorInitials({ author, locale })}
    {/if}
  </ContentAvatar>
  <span
    class={[
      "flex min-w-0 flex-col gap-[0.2rem] wrap-anywhere",
      compactBallot &&
        `
          compact-ballot:flex-row compact-ballot:flex-wrap
          compact-ballot:items-baseline compact-ballot:gap-x-2
        `,
    ]}
  >
    <span
      class={[
        "text-sm font-medium",
        deletedAccount ? "text-ink-light" : "text-ink-darkest",
        compactBallot && "compact-ballot:text-xs",
      ]}
      ><bdi
        ><HighlightedText
          text={contentAuthorName(author)}
          search={author.username ? search : undefined}
        /></bdi
      ></span
    >
    {#if timestamp !== undefined || author.detail}
      <span class="text-xs/[1.2] font-normal text-ink-light">
        {author.detail}
        {#if timestamp !== undefined}
          {@const now = $contentAuthorClock}
          <!-- A new submission can be newer than the shared clock's last tick. -->
          {@const iso = new Date(timestamp).toISOString()}
          {@const exact = formatExactTime({ timestamp, locale })}
          {#if author.detail}<span aria-hidden="true"> · </span>{/if}
          <time datetime={iso} title={now === undefined ? iso : exact}
            >{now === undefined
              ? iso
              : formatRelativeTime({
                  timestamp,
                  now: Math.max(now, timestamp),
                  locale,
                })}</time
          >
        {/if}
      </span>
    {/if}
  </span>
</span>
