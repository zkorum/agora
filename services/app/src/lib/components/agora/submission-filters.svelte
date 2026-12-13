<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import SearchForm from "$ui/shared/search-form.svelte";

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
  <div class="flex flex-wrap gap-2">
    {#each choices as choice (choice)}
      <Button
        size="control"
        class="max-w-full flex-wrap wrap-anywhere whitespace-normal"
        variant={choice === value ? "solid" : "neutral"}
        aria-pressed={choice === value}
        onclick={() => {
          onchange(choice);
        }}
      >
        {labels[choice]}
        {#if counts}
          <ModerationCount count={counts[choice]} active={choice === value} />
        {/if}
      </Button>
    {/each}
  </div>
</div>
