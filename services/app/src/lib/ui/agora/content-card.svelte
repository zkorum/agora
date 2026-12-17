<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { contentAuthorName } from "$logic/agora/content-author.js";
  import { getGatheringCardFields } from "$logic/agora/gathering-format.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import ContentAuthor from "./content-author.svelte";
  import GatheringAnswerList from "./gathering-answer-list.svelte";
  import type { ContentCardProps } from "./view-types.js";

  let { author, fields, position, onread, translation }: ContentCardProps =
    $props();
  const previewId = $props.id();
  const preview = $derived(
    getGatheringCardFields({ fields, locale: getLocale() }),
  );
</script>

<article
  class="
    @container/card grid min-w-0 gap-2 rounded-xl border border-sky-lighter
    bg-sky-white p-3
    md:gap-3 md:p-6
  "
>
  <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
    <ContentAuthor {author} />
    <Button
      variant="neutral"
      size="control"
      aria-haspopup="dialog"
      aria-describedby={previewId}
      title={m.gathering_analysis_read()}
      aria-label={`${m.gathering_analysis_read()}: ${contentAuthorName(author)} · ${m.gathering_response_position(
        {
          current: formatExactAmount(position.current),
          total: formatExactAmount(position.total),
        },
      )}`}
      class="
        max-w-full wrap-anywhere whitespace-normal
        @max-[17rem]/card:min-w-11 @max-[17rem]/card:px-2
        pointer-coarse:min-h-11
      "
      onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
        onread(event.currentTarget);
      }}
    >
      <span class="@max-[17rem]/card:hidden">{m.gathering_analysis_read()}</span
      >
      <span class="@min-[17rem]/card:hidden"
        ><Icon name="chevronForward" /></span
      >
    </Button>
  </div>
  <div id={previewId}>
    <GatheringAnswerList fields={preview} compact />
  </div>
  {@render translation?.()}
</article>
