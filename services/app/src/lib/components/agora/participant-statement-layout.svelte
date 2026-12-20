<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { type Snippet, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import type { Client } from "#lib/api/generated/client/index.js";
  import { postApiV1ConversationParticipantFeedback } from "#lib/api/generated/sdk.gen.js";
  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { observeFloatingAction } from "$ui/agora/participant-action-placement.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import Select from "$ui/shared/select.svelte";

  import ModerationCount from "./moderation-count.svelte";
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
  const desktop = new MediaQuery(desktopMediaQueries.md);
  const floating = $derived(!desktop.current && tabBarHeight > 0);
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
      // Short and enlarged layouts should not lose a third of their pane
      // to two sticky bars.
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
  <!-- -mt-4 offsets ParticipantActionBar’s mb-6 to match the list gap. -->
  <div
    id={toolbarId}
    class={[
      `
        @container/statement-toolbar -mt-4 box-content flex min-h-11 max-w-full
        min-w-0 flex-wrap items-center justify-end gap-2 py-1
        md:border-b md:bg-sky-off-white
      `,
      pinnedHeight > 0 &&
        "sticky top-(--analysis-sticky-top) z-10 bg-sky-off-white",
      listUnderToolbar ? "md:border-sky-light" : "md:border-transparent",
    ]}
  >
    <span aria-live="polite" class="sr-only">
      {updates ? m.polis_new_opinions() : ""}
    </span>
    {#if updates}
      <!-- Mirror the actions’ width with a spacer that shrinks first on narrow screens. -->
      <div
        class="
          flex min-w-0 flex-1 justify-center
          before:w-[calc(100cqi-100%)]
        "
      >
        <Button
          size="control"
          variant="solid"
          class="
            max-w-full min-w-0 shrink-0 shadow-lg ring-1 ring-white/70
            max-md:gap-1.5 max-md:px-3
            md:min-h-11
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
          pointer-fine:min-h-8 pointer-fine:py-1
          @max-[9rem]/statement-toolbar:gap-1 @max-[9rem]/statement-toolbar:px-1.5
        "
        placeholder={m.polis_filter_title()}
        contentClass="w-80"
        onValueChange={(next: ParticipantStatementFilter | undefined) => {
          if (next !== undefined) controls.onfilter(next);
        }}
      >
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
      {@const add = controls.add}
      <Button
        variant="tinted-outline"
        size="control"
        class={[
          "min-h-11 max-w-full whitespace-normal",
          floating &&
            `
              inset-s-[15px] mx-auto w-md justify-start rounded-xl text-start
              disabled:text-sky-dark disabled:opacity-100
            `,
        ]}
        {@attach floating && observeFloatingAction}
        data-workspace-floating-action={floating ? "" : undefined}
        data-resume-statement={add.resume ? "" : undefined}
        bind:ref={composerTrigger}
        aria-haspopup="dialog"
        disabled={add.disabled}
        loading={add.busy}
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
          add.open(event.currentTarget);
        }}
      >
        {#if !add.busy && floating}
          <span class="icon-[lucide--pencil] size-4 shrink-0" aria-hidden="true"
          ></span>
        {:else if !add.busy}
          <Icon name="plus" size={16} />
        {/if}
        {add.resume
          ? m.participant_statement_draft_resume()
          : m.participant_statement_add()}
      </Button>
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
  {@attach showToolbar &&
    (desktop.current || !!updates) &&
    tabBarHeight > 0 &&
    observeList}
>
  {@render panels()}
</div>
