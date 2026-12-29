<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { type Snippet, untrack } from "svelte";

  import type { Client } from "#lib/api/generated/client/index.js";
  import { postApiV1ConversationParticipantFeedback } from "#lib/api/generated/sdk.gen.js";
  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Select from "$ui/shared/select.svelte";

  import ModerationCount from "./moderation-count.svelte";
  import ParticipantStatementButton from "./participant-statement-button.svelte";
  import type {
    ParticipantStatementControls,
    ParticipantStatementFilter,
  } from "./view-types.js";

  let {
    dir,
    tabBarHeight,
    controls,
    feedback,
    updates,
    filterOpen = $bindable(false),
    composerTrigger = $bindable(null),
    panels,
  }: {
    dir: "ltr" | "rtl";
    tabBarHeight: number;
    controls: ParticipantStatementControls | undefined;
    updates?: { busy: boolean; show: () => Promise<void> };
    feedback?: {
      conversationSlugId: string;
      viewerId: string | undefined;
      client: Client | undefined;
      checkEmptyFilters?: boolean;
    };
    filterOpen?: boolean;
    composerTrigger?: HTMLElement | null;
    panels: Snippet;
  } = $props();

  const toolbarId = $props.id();
  // Preview has no QueryClient. Only the mode is fixed for this layout's lifetime.
  const live = untrack(() => feedback !== undefined);
  const summary = live
    ? createQuery(() => {
        const { conversationSlugId, viewerId, client } = feedback ?? {};
        return {
          queryKey: [
            "contribution-submissions",
            viewerId,
            conversationSlugId,
            "counts",
          ],
          enabled:
            (filterOpen || !!feedback?.checkEmptyFilters) &&
            !!client &&
            !!conversationSlugId,
          gcTime: 0,
          ...safeReadRetry,
          queryFn: async ({ signal }) => {
            if (!client || !conversationSlugId)
              throw new Error("Missing reader");
            const { data } = await postApiV1ConversationParticipantFeedback({
              client,
              signal,
              throwOnError: true,
              cache: "no-store",
              body: { conversationSlugId, view: "counts" },
            });
            return data.counts ?? null;
          },
        };
      })
    : undefined;
  const counts = $derived(summary?.isError ? undefined : summary?.data);
  // An empty public list can still have personal submissions or moderation
  // history. If the count read fails, keep those views reachable.
  const hideFilters = $derived(
    feedback?.checkEmptyFilters &&
      !filterOpen &&
      (summary?.isPending === true ||
        (counts && !counts.history && !counts.pending && !counts.rejected)),
  );
  const showToolbar = $derived(
    controls &&
      (!!updates ||
        !!controls.add ||
        (!hideFilters && controls.items.length > 1)),
  );
  let pinnedHeight = $state(0);
  let listUnderToolbar = $state(false);

  function observeList(list: HTMLElement) {
    const pane = list.closest("main");
    const toolbar = document.getElementById(toolbarId);
    if (!toolbar) return;
    const stickyTop = tabBarHeight;
    let observer: IntersectionObserver | undefined;
    const measure = () => {
      const available =
        pane?.clientHeight ?? document.documentElement.clientHeight;
      const height = toolbar.offsetHeight;
      const stickyBottom = stickyTop + height;
      observer?.takeRecords();
      observer?.disconnect();
      pinnedHeight = stickyBottom * 3 <= available ? height : 0;
      if (!pinnedHeight) {
        listUnderToolbar = false;
        return;
      }
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries)
            listUnderToolbar = entry.intersectionRatio > 0;
        },
        {
          root: pane,
          rootMargin: `0px 0px ${stickyBottom - available}px 0px`,
          threshold: Number.EPSILON,
        },
      );
      // Observe the list itself so a single long scroll cannot jump past
      // a sentinel without reporting overlap.
      observer.observe(list);
    };
    const resize = new ResizeObserver(measure);
    if (pane) resize.observe(pane);
    else window.addEventListener("resize", measure);
    resize.observe(toolbar, { box: "border-box" });
    return () => {
      if (!pane) window.removeEventListener("resize", measure);
      resize.disconnect();
      observer?.takeRecords();
      observer?.disconnect();
      pinnedHeight = 0;
      listUnderToolbar = false;
    };
  }
</script>

{#if controls && showToolbar}
  <div
    id={toolbarId}
    {dir}
    class={[
      `
        @container/statement-toolbar -mt-4 box-content flex min-h-11 max-w-full
        min-w-0 items-center gap-2 py-1
        md:justify-end md:border-b md:bg-sky-off-white
      `,
      pinnedHeight > 0 &&
        "sticky top-(--analysis-sticky-top) z-10 bg-sky-off-white",
      listUnderToolbar &&
        !filterOpen &&
        `
          max-md:group-data-scrolling-away/workspace:not-has-focus-visible:not-has-aria-busy:pointer-events-none
          max-md:group-data-scrolling-away/workspace:not-has-focus-visible:not-has-aria-busy:opacity-0
          max-md:motion-safe:not-has-focus-visible:transition-opacity
        `,
      listUnderToolbar ? "md:border-sky-light" : "md:border-transparent",
    ]}
  >
    <span aria-live="polite" class="sr-only">
      {updates ? m.polis_new_opinions() : ""}
    </span>
    {#if updates}
      <div
        class="
          flex min-w-11 flex-1 justify-center
          max-md:order-1
          md:@min-[32rem]/statement-toolbar:before:w-[calc(100cqi-100%)]
        "
      >
        <Button
          size="control"
          variant="solid"
          class="
            min-h-11 max-w-full min-w-11 shrink-0 shadow-lg ring-1 ring-white/70
            @max-[32rem]/statement-toolbar:size-11
            @max-[32rem]/statement-toolbar:px-0
            [&&]:rounded-full [&&]:py-0.5
          "
          title={m.polis_new_opinions()}
          aria-label={m.polis_new_opinions()}
          loading={updates.busy}
          onclick={updates.show}
        >
          {#if !updates.busy}
            <span
              class="icon-[lucide--arrow-up] size-5 shrink-0"
              aria-hidden="true"
            ></span>
          {/if}
          <span
            class="
              line-clamp-2 leading-4 text-balance wrap-anywhere
              whitespace-normal
              @max-[32rem]/statement-toolbar:hidden
            ">{m.polis_new_opinions()}</span
          >
        </Button>
      </div>
    {/if}
    {#if controls.items.length > 1}
      <Select
        type="single"
        items={controls.items}
        {dir}
        bind:open={filterOpen}
        value={controls.value}
        triggerProps={{ "aria-label": m.polis_filter_title() }}
        triggerClass="
          min-h-11 max-w-full border-none enabled:bg-transparent
          enabled:text-ink-light enabled:hover:bg-sky-lighter
          enabled:focus-visible:ring-primary-base focus-visible:outline-hidden
          md:pointer-fine:min-h-8 md:pointer-fine:py-1
          @max-[20rem]/statement-toolbar:gap-1 @max-[20rem]/statement-toolbar:px-1.5
        "
        placeholder={m.polis_filter_title()}
        contentClass="w-80"
        onValueChange={(next: ParticipantStatementFilter | undefined) => {
          if (next !== undefined) controls.onfilter(next);
        }}
      >
        {#snippet triggerLabel(
          item: ParticipantStatementControls["items"][number],
        )}
          <span class="block truncate">{item.label}</span>
        {/snippet}
        {#snippet itemLabel(
          item: ParticipantStatementControls["items"][number],
        )}
          <span class="flex items-center justify-between gap-2">
            {item.label}
            {#if item.value === "moderated" && counts?.history}
              <ModerationCount count={counts.history} label={item.label} />
            {/if}
          </span>
          {#if item.value === "my_statements" && counts}
            {#each [{ label: m.submission_pending(), count: counts.pending }, { label: m.submission_rejected(), count: counts.rejected }] as status (status.label)}
              {#if status.count}
                <span class="flex items-center gap-1 text-xs font-normal">
                  {status.label}
                  <ModerationCount count={status.count} />
                </span>
              {/if}
            {/each}
          {/if}
        {/snippet}
      </Select>
    {/if}
    {#if controls.add}
      <ParticipantStatementButton
        add={controls.add}
        class="max-md:order-2 max-md:ms-auto max-md:max-w-1/2 max-md:shrink-0"
        bind:composerTrigger
      />
    {/if}
  </div>
{/if}
<div
  class={[
    showToolbar &&
      `
        mt-2
        [&_:is(button,input,a,[tabindex])]:scroll-mt-[calc(var(--analysis-sticky-top,0px)+var(--statement-sticky-height)+6px)]
      `,
  ]}
  style:--statement-sticky-height={`${pinnedHeight}px`}
  {@attach showToolbar && tabBarHeight > 0 && observeList}
>
  {@render panels()}
</div>
