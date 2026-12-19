<script lang="ts">
  import type { Snippet } from "svelte";

  import type { StatementActionResult } from "#lib/api/mapping-moderation.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { contentAuthorName } from "$logic/agora/content-author.js";
  import { submittedStatementAuthor } from "$logic/agora/statement-identity.js";
  import ContributionReviewActions from "$ui/agora/contribution-review-actions.svelte";
  import OpinionVoteBar from "$ui/agora/opinion-vote-bar.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import type { OpinionReviewAction } from "$ui/agora/view-types.js";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import HighlightedText from "$ui/shared/highlighted-text.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";

  import {
    localizedOptions,
    type ModerationOpinion,
    moderationReasons as reasons,
    type OpinionMove,
  } from "./opinion-moderation.js";
  import StatementActionDialog from "./statement-action-dialog.svelte";

  let {
    opinions,
    comparisons = false,
    onmove,
    onundo,
    dir = "ltr",
    heading = m.opinion_feed_title(),
    pageControls,
    onfilter,
    filter: selectedFilter,
    pending = false,
    externalFilter,
    onreturnfocus,
    reports,
    canModerate,
    search: highlightSearch,
  }: {
    opinions: readonly ModerationOpinion[];
    comparisons?: boolean;
    onmove:
      | ((
          change: OpinionMove,
        ) => StatementActionResult | Promise<StatementActionResult>)
      | undefined;
    onundo:
      | ((
          opinionSlugId: string,
        ) => StatementActionResult | Promise<StatementActionResult>)
      | undefined;
    dir?: "ltr" | "rtl";
    heading?: string;
    pageControls?: Snippet;
    onfilter?: (filter: "review" | "history") => void;
    filter?: "review" | "history";
    pending?: boolean;
    externalFilter?: "all" | "visible" | "moderated" | "reported";
    onreturnfocus?: (target: {
      opinionSlugId: string;
      opener: HTMLElement;
    }) => void;
    reports?: Snippet<[string]>;
    canModerate?: (slug: string) => boolean;
    search?: string;
  } = $props();
  const reasonItems = $derived(localizedOptions(reasons));
  const filterLabels = {
    review: m.moderation_statement_review,
    history: m.moderation_history,
  };
  type ReviewFilter = keyof typeof filterLabels;
  let previewFilter = $state<ReviewFilter>("review");
  const filter = $derived(selectedFilter ?? previewFilter);
  let query = $state("");
  const matching = $derived.by(() => {
    const locale = getLocale();
    const normalize = (text: string) =>
      text.normalize().toLocaleLowerCase(locale);
    const needle = externalFilter ? "" : normalize(query.trim());
    const groups: Record<ReviewFilter, ModerationOpinion[]> = {
      review: [],
      history: [],
    };
    for (const opinion of opinions) {
      if (
        !needle ||
        normalize(opinion.text).includes(needle) ||
        (opinion.identity.kind === "submitted" &&
          normalize(
            contentAuthorName(submittedStatementAuthor(opinion.identity)),
          ).includes(needle))
      ) {
        groups[
          opinion.move &&
          externalFilter !== "all" &&
          externalFilter !== "reported"
            ? "history"
            : "review"
        ].push(opinion);
      }
    }
    return groups;
  });
  const filters = $derived(
    localizedOptions(filterLabels).map((item) => ({
      ...item,
      count: onfilter ? undefined : matching[item.value].length,
    })),
  );
  interface ActionRequest {
    kind: OpinionReviewAction["kind"];
    opinion: ModerationOpinion;
    opener: HTMLElement;
  }
  let request = $state.raw<ActionRequest>();
  function reviewAction(
    opinion: ModerationOpinion,
  ): OpinionReviewAction | undefined {
    const kind = opinion.move ? "undo" : "moderate";
    if (canModerate && !canModerate(opinion.opinionSlugId)) return undefined;
    if (opinion.identity.kind === "seed" && kind === "moderate")
      return undefined;
    if (!(kind === "undo" ? onundo : onmove)) return undefined;
    return {
      kind,
      onopen(opener) {
        request = { kind, opinion, opener };
      },
    };
  }
  function actionFor({ kind, opinion }: ActionRequest) {
    const id = opinion.opinionSlugId;
    const row = opinions.find(({ opinionSlugId }) => opinionSlugId === id);
    const current =
      row?.text === opinion.text &&
      row.move?.reason === opinion.move?.reason &&
      row.move?.explanation === opinion.move?.explanation;
    switch (kind) {
      case "undo":
        return {
          kind,
          description: comparisons
            ? m.moderation_comparison_undo_confirm_description()
            : m.moderation_undo_confirm_description(),
          onconfirm:
            current && opinion.move && onundo ? () => onundo(id) : undefined,
        };
      case "moderate":
        return {
          kind,
          description: comparisons
            ? m.moderation_comparison_moderate_effect()
            : m.moderation_moderate_effect(),
          reasons: reasonItems,
          onconfirm:
            current && !opinion.move && onmove
              ? (details: Pick<OpinionMove, "reason" | "explanation">) =>
                  onmove({ opinionSlugId: id, ...details })
              : undefined,
        };
    }
  }
  let search: HTMLInputElement | null = $state(null);
  function restoreFocus({ opener, opinion }: ActionRequest) {
    if (onreturnfocus) {
      onreturnfocus({ opener, opinionSlugId: opinion.opinionSlugId });
      return;
    }
    (opener.isConnected ? opener : search)?.focus({ preventScroll: true });
  }
</script>

<section {dir} aria-label={heading}>
  <Panel title={heading} appearance="activity">
    {#if !externalFilter}
      <div
        class="
          flex flex-wrap items-center justify-between gap-3 border-b
          border-sky-lighter pb-4
        "
      >
        <SearchField
          label={m.opinion_feed_search()}
          bind:value={query}
          bind:ref={search}
        />
        <SegmentedControl
          label={m.opinion_feed_title()}
          appearance="filter"
          items={filters}
          value={filter}
          onchange={(value: string) => {
            if (value === "review" || value === "history") {
              if (onfilter) onfilter(value);
              else previewFilter = value;
            }
          }}
          rootProps={{ dir }}
        />
      </div>
    {/if}
    <div class="grid gap-2 pt-4">
      {#each matching[filter] as opinion (opinion.opinionSlugId)}
        <article
          class="
            min-w-0 rounded-xl border border-sky-lighter bg-sky-white
            p-[clamp(16px,2vw,24px)] wrap-anywhere
          "
        >
          <StatementCardHeader
            identity={opinion.identity}
            search={highlightSearch}
          >
            {#snippet actions()}
              <ContributionReviewActions
                text={opinion.text}
                link={opinion.link}
                {dir}
                action={reviewAction(opinion)}
                onModerateParticipant={opinion.onModerateParticipant}
              />
            {/snippet}
          </StatementCardHeader>
          <ExpandableText class="text-statement text-ink-base">
            <HighlightedText text={opinion.text} search={highlightSearch} />
          </ExpandableText>
          {@render reports?.(opinion.opinionSlugId)}
          {#if opinion.move}
            <p class="mt-3 rounded-lg bg-sky-lightest p-2.5">
              <strong
                >{m.moderation_moderated()} · {reasons[
                  opinion.move.reason
                ]()}</strong
              >{#if opinion.move.explanation}<br />{opinion.move
                  .explanation}{/if}
            </p>
          {/if}
          {#if opinion.voteBreakdown}<OpinionVoteBar
              voteBreakdown={opinion.voteBreakdown}
              compact
            />{/if}
        </article>
      {:else}{#if !pending}<p>{m.opinion_feed_empty()}</p>{/if}{/each}
    </div>
    {@render pageControls?.()}
  </Panel>
</section>

{#if request}
  {@const target = request}
  {#key target}
    <StatementActionDialog
      {dir}
      text={target.opinion.text}
      action={actionFor(target)}
      onclose={() => {
        if (request === target) request = undefined;
      }}
      returnFocus={() => {
        restoreFocus(target);
      }}
    />
  {/key}
{/if}
