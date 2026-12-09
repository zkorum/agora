<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { contentAuthorName } from "$logic/agora/content-author.js";
  import { submittedStatementAuthor } from "$logic/agora/statement-identity.js";
  import OpinionReviewActions from "$ui/agora/opinion-review-actions.svelte";
  import OpinionVoteBar from "$ui/agora/opinion-vote-bar.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import type { OpinionReviewAction } from "$ui/agora/view-types.js";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import type { SelectItem } from "$ui/shared/view-types.js";

  import type { ModerationReason } from "../../../../../shared/src/types/zod.js";
  import type { ModerationOpinion, OpinionMove } from "./opinion-moderation.js";
  import StatementActionDialog from "./statement-action-dialog.svelte";

  let {
    opinions,
    comparisons = false,
    onmove,
    onundo,
    dir = "ltr",
    heading = m.opinion_feed_title(),
  }: {
    opinions: readonly ModerationOpinion[];
    comparisons?: boolean;
    onmove: ((change: OpinionMove) => boolean | Promise<boolean>) | undefined;
    onundo: ((opinionSlugId: string) => boolean | Promise<boolean>) | undefined;
    dir?: "ltr" | "rtl";
    heading?: string;
  } = $props();
  const reasons = {
    misleading: m.opinion_reason_misleading,
    antisocial: m.opinion_reason_antisocial,
    illegal: m.opinion_reason_illegal,
    doxing: m.opinion_reason_doxing,
    sexual: m.opinion_reason_sexual,
    spam: m.opinion_reason_spam,
    off_topic: m.opinion_reason_off_topic,
    other: m.opinion_reason_other,
  } satisfies Record<ModerationReason, () => string>;
  function localizedOptions<Value extends string>(
    labels: Record<Value, () => string>,
  ): SelectItem<Value>[] {
    const items: SelectItem<Value>[] = [];
    for (const value in labels) items.push({ value, label: labels[value]() });
    return items;
  }
  const reasonItems = $derived(localizedOptions(reasons));
  const filterLabels = {
    review: m.moderation_statement_review,
    history: m.moderation_history,
  };
  type ReviewFilter = keyof typeof filterLabels;
  let filter = $state<ReviewFilter>("review");
  let query = $state("");
  const matching = $derived.by(() => {
    const locale = getLocale();
    const normalize = (text: string) =>
      text.normalize().toLocaleLowerCase(locale);
    const needle = normalize(query.trim());
    const groups: Record<ReviewFilter, ModerationOpinion[]> = {
      review: [],
      history: [],
    };
    for (const opinion of opinions) {
      if (
        !needle ||
        normalize(opinion.text).includes(needle) ||
        normalize(
          contentAuthorName(submittedStatementAuthor(opinion.identity)),
        ).includes(needle)
      ) {
        groups[opinion.move ? "history" : "review"].push(opinion);
      }
    }
    return groups;
  });
  const filters = $derived(
    localizedOptions(filterLabels).map((item) => ({
      ...item,
      count: matching[item.value].length,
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
    if (!(kind === "undo" ? onundo : onmove)) return undefined;
    return {
      kind,
      onopen(opener) {
        request = { kind, opinion, opener };
      },
    };
  }
  function actionFor({ kind, opinion }: ActionRequest) {
    const current = opinions.includes(opinion);
    const id = opinion.opinionSlugId;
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
  function restoreFocus(opener: HTMLElement) {
    (opener.isConnected ? opener : search)?.focus({ preventScroll: true });
  }
</script>

<section {dir} aria-label={heading}>
  <Panel title={heading} appearance="activity">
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
          if (value === "review" || value === "history") filter = value;
        }}
        rootProps={{ dir }}
      />
    </div>
    <div class="grid gap-2 pt-4">
      {#each matching[filter] as opinion (opinion.opinionSlugId)}
        <article
          class="
            min-w-0 rounded-xl border border-sky-lighter bg-sky-white
            p-[clamp(16px,2vw,24px)] wrap-anywhere
          "
        >
          <StatementCardHeader identity={opinion.identity}>
            {#snippet actions()}
              <OpinionReviewActions
                text={opinion.text}
                {dir}
                action={reviewAction(opinion)}
              />
            {/snippet}
          </StatementCardHeader>
          <ExpandableText
            class="text-statement text-ink-base"
            text={opinion.text}
          />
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
      {:else}<p>{m.opinion_feed_empty()}</p>{/each}
    </div>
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
        restoreFocus(target.opener);
      }}
    />
  {/key}
{/if}
