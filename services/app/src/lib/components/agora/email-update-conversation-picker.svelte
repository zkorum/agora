<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { EMAIL_UPDATE_ACTIVITY_LIMIT } from "$logic/agora/email-update.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Popover from "$ui/shared/popover.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import { createSelectionSearch } from "$ui/shared/selection.js";

  import type { EmailUpdateActivity } from "./email-update-activity.js";

  let {
    activities,
    selected,
    triggerId,
    hintId,
    onchange,
    maxSelection = EMAIL_UPDATE_ACTIVITY_LIMIT,
  }: {
    activities: readonly PickableActivity[];
    selected: readonly PickableActivity[];
    triggerId: string;
    hintId: string;
    onchange: (ids: readonly string[]) => void;
    maxSelection?: number;
  } = $props();
  type PickableActivity = Pick<EmailUpdateActivity, "id" | "title"> &
    Partial<Pick<EmailUpdateActivity, "kind" | "method">>;

  const uid = $props.id();
  const pageSize = 20;
  let open = $state(false);
  let query = $state("");
  let page = $state(0);
  const ids = $derived(new Set(selected.map(({ id }) => id)));
  const items = $derived(
    activities.map(({ id, title, kind, method }) => ({
      value: id,
      label: title,
      kind,
      method,
    })),
  );
  const search = $derived(createSelectionSearch(items));
  const matches = $derived(query.trim() ? search(query) : items);
  const lastPage = $derived(
    Math.max(0, Math.ceil(matches.length / pageSize) - 1),
  );
  const currentPage = $derived(Math.min(page, lastPage));
  const start = $derived(currentPage * pageSize);
  const visible = $derived(matches.slice(start, start + pageSize));
  const additional = $derived(
    query.trim() && matches.length <= maxSelection
      ? matches.filter(({ value }) => !ids.has(value))
      : [],
  );
  const overLimit = $derived(activities.length > maxSelection);
  const canAddMatches = $derived(
    additional.length > 0 && ids.size + additional.length <= maxSelection,
  );

  function changeQuery(value: string) {
    query = value;
    page = 0;
  }
  function changeOpen(next: boolean) {
    open = next;
    if (!next) changeQuery("");
  }
  function chooseAll() {
    if (!overLimit) onchange(activities.map(({ id }) => id));
  }
  function addMatches() {
    if (canAddMatches)
      onchange([...ids, ...additional.map(({ value }) => value)]);
  }
  function toggle(id: string) {
    if (ids.has(id)) onchange([...ids].filter((value) => value !== id));
    else if (ids.size < maxSelection) onchange([...ids, id]);
  }
  function focusFirst() {
    const results = document.getElementById(`${uid}-results`);
    const first = results?.querySelector<HTMLElement>(
      "[role=checkbox]:not(:disabled)",
    );
    (first ?? results)?.focus();
  }
  async function changePage(next: number) {
    page = next;
    await tick();
    focusFirst();
  }
</script>

<div class="grid min-w-0 justify-items-start gap-1">
  <Popover
    label={m.email_update_choose()}
    bind:open={() => open, changeOpen}
    triggerProps={{
      id: triggerId,
      "aria-describedby": `${hintId} ${uid}-summary`,
    }}
    contentProps={{
      align: "start",
      dir: getTextDirection(),
      class: "grid w-sm gap-2 p-3 [--search-field-width:100%]",
    }}
  >
    {#snippet trigger()}
      <span class="icon-[lucide--list-checks] size-4" aria-hidden="true"></span>
      {m.email_update_choose()}
      <span class="icon-[lucide--chevron-down] size-4" aria-hidden="true"
      ></span>
    {/snippet}
    <SearchField
      label={m.participant_project_search()}
      aria-controls={`${uid}-results`}
      bind:value={() => query, changeQuery}
      onkeydown={(event: KeyboardEvent) => {
        if (event.key === "ArrowDown" && !event.isComposing && visible.length) {
          event.preventDefault();
          focusFirst();
        }
      }}
    />
    <p role="status" class="text-sm font-semibold">
      {m.selector_selected_count({ count: formatExactAmount(ids.size) })}
    </p>
    <div class="flex flex-wrap gap-1">
      <Button
        variant="neutral"
        size="control"
        class="max-w-full whitespace-normal"
        disabled={overLimit || ids.size === activities.length}
        onclick={chooseAll}
      >
        {m.email_update_select_all()}
      </Button>
      {#if query.trim()}
        <Button
          variant="neutral"
          size="control"
          class="max-w-full whitespace-normal"
          disabled={!canAddMatches}
          onclick={addMatches}
        >
          {m.email_update_select_matches()}
        </Button>
      {/if}
      <Button
        variant="ghost"
        size="control"
        disabled={!ids.size}
        onclick={() => {
          onchange([]);
        }}
      >
        {m.selector_clear()}
      </Button>
    </div>
    {#if overLimit}
      <p class="text-sm text-ink-light">
        {m.email_update_selection_limit({
          limit: formatExactAmount(maxSelection),
        })}
      </p>
    {/if}
    <div
      id={`${uid}-results`}
      tabindex="-1"
      class="
        max-h-52 overflow-y-auto overscroll-contain border-y border-sky-lighter
        px-1 wrap-anywhere
      "
    >
      {#each visible as item (item.value)}
        <CheckboxField
          label={item.label}
          aria-label={item.label}
          aria-describedby={item.kind ? `${uid}-${item.value}-kind` : undefined}
          labelDir="auto"
          checked={ids.has(item.value)}
          disabled={!ids.has(item.value) && ids.size >= maxSelection}
          onCheckedChange={() => {
            toggle(item.value);
          }}
        >
          {#snippet leading()}
            {#if item.kind}<span id={`${uid}-${item.value}-kind`}>
                <ConversationBadge
                  kind={item.kind}
                  method={item.method}
                  variant="icon"
                />
              </span>{/if}
          {/snippet}
        </CheckboxField>
      {:else}
        <p role="status" class="py-3 text-sm text-ink-light"
          >{m.participant_project_search_empty()}</p
        >
      {/each}
    </div>
    {#if lastPage > 0}
      <div class="flex flex-wrap items-center justify-between gap-1">
        <Button
          variant="quiet"
          size="control"
          disabled={currentPage === 0}
          onclick={() => changePage(currentPage - 1)}
          >{m.authoring_previous()}</Button
        >
        <span role="status" class="text-sm text-ink-light"
          >{m.explore_results_shown({
            shown: `${formatExactAmount(start + 1)}–${formatExactAmount(start + visible.length)}`,
            total: formatExactAmount(matches.length),
          })}</span
        >
        <Button
          variant="quiet"
          size="control"
          disabled={currentPage === lastPage}
          onclick={() => changePage(currentPage + 1)}
          >{m.authoring_next()}</Button
        >
      </div>
    {/if}
    <Button
      size="control"
      variant="solid"
      class="justify-self-end"
      onclick={() => {
        changeOpen(false);
      }}>{m.authoring_done()}</Button
    >
  </Popover>
  <p id={`${uid}-summary`} class="text-sm text-ink-light">
    {m.selector_selected_count({ count: formatExactAmount(ids.size) })}
    {#if selected.length > 0 && selected.length <= 3}
      <span aria-hidden="true"> · </span>
      {#each selected as activity, index (activity.id)}
        {#if index}<span aria-hidden="true"> · </span>{/if}<bdi
          class="wrap-anywhere">{activity.title}</bdi
        >
      {/each}
    {/if}
  </p>
</div>
