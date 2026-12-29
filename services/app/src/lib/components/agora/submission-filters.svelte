<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import SearchForm from "$ui/shared/search-form.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import type { SegmentedControlItem } from "$ui/shared/view-types.js";

  import ModerationCount from "./moderation-count.svelte";

  type Filter = "all" | "pending" | "visible" | "moderated" | "reported";
  let {
    value,
    counts,
    onchange,
    search = $bindable(""),
    gathering = false,
    isQv = false,
  }: {
    value: Filter;
    counts: Record<Filter, number> | undefined;
    onchange: (filter: Filter) => void;
    search?: string;
    gathering?: boolean;
    isQv?: boolean;
  } = $props();
  let draft = $derived(search);
  const choices = $derived<Filter[]>(
    isQv
      ? ["all", "reported"]
      : ["all", "pending", "reported", "visible", "moderated"],
  );
  const labels = $derived({
    all: gathering ? m.submission_all_responses() : m.submission_all(),
    pending: m.submission_pending(),
    reported: m.abuse_reported(),
    visible: m.submission_visible(),
    moderated: m.moderation_moderated(),
  });
</script>

<div class="grid gap-3">
  <SearchForm
    maxlength={200}
    label={gathering
      ? m.submission_search_responses()
      : m.opinion_feed_search()}
    bind:value={draft}
    onsubmit={() => {
      search = draft.trim();
    }}
  />
  <SegmentedControl
    appearance="underline"
    label={m.opinion_feed_title()}
    rootProps={{ dir: getTextDirection() }}
    {value}
    items={choices.map((choice) => ({
      value: choice,
      label: labels[choice],
      count: counts?.[choice],
    }))}
    {onchange}
  >
    {#snippet itemContent(item: SegmentedControlItem<Filter>)}
      {item.label}
      {#if item.count !== undefined}
        <ModerationCount count={item.count} active={item.value === value} />
      {/if}
    {/snippet}
  </SegmentedControl>
</div>
