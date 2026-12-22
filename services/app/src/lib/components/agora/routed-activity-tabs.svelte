<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";
  import { page } from "$app/state";
  import { isEmbedRoute } from "$logic/agora/participant-paths.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { conversationTabClass } from "$ui/shared/tabs.svelte";

  import LinkedContributionDecision from "./linked-contribution-decision.svelte";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import {
    type ParticipantCounts,
    participantCountScope,
    reportStatementCount,
  } from "./participant-count-details.js";

  let {
    conversationSlugId,
    sharePublicSlug,
    href,
    analysis,
    method,
    statementCount,
    counts,
    pinnedHeight = $bindable(0),
  }: {
    conversationSlugId: string;
    sharePublicSlug: string | undefined;
    href: string;
    analysis: boolean;
    method: "polis" | "comparisons" | "qv" | "gathering";
    statementCount?: number;
    counts: ParticipantCounts | undefined;
    pinnedHeight?: number;
  } = $props();
  const displayedStatementCount = $derived(
    analysis
      ? (reportStatementCount(counts) ?? statementCount)
      : statementCount,
  );
  const label = $derived(
    method === "polis"
      ? m.prioritization_analysis_statements()
      : method === "gathering"
        ? m.authoring_response_preview()
        : m.app_nav_participate(),
  );
  const countId = $props.id();
  const workspace = getWorkspaceProjects();
  const decisionSlug = $derived(
    browser && !isEmbedRoute(page.route.id)
      ? /^#decision-([A-Za-z0-9_-]{1,8})$/.exec(page.url.hash)?.[1]
      : undefined,
  );
</script>

<!-- The bar's own bounding box stops moving once it sticks to the pane. -->
<div data-conversation-tabs-start aria-hidden="true" class="h-0"></div>
<ParticipantActionBar
  {conversationSlugId}
  {sharePublicSlug}
  {counts}
  bind:pinnedHeight
>
  {#snippet list()}
    <nav
      data-conversation-tabs
      class="flex min-w-0 items-center gap-2"
      aria-label={m.draft_preview_sections()}
    >
      <Button
        variant="unstyled"
        class={conversationTabClass}
        aria-current={analysis ? undefined : "page"}
        aria-label={label}
        aria-describedby={displayedStatementCount === undefined
          ? undefined
          : countId}
        title={label}
        {href}
      >
        <Icon
          name={method === "polis"
            ? "opinion"
            : method === "gathering"
              ? "gathering"
              : "ranking"}
          size={16}
        />
        {#if displayedStatementCount !== undefined}
          <span id={countId} class="tabular-nums"
            ><AnimatedAmount
              amount={displayedStatementCount}
              scope={participantCountScope({ counts, conversationSlugId })}
            /></span
          >
        {/if}
        <span class="@max-[29rem]/action-bar:sr-only">{label}</span>
      </Button>
      <Button
        variant="unstyled"
        class={conversationTabClass}
        aria-current={analysis ? "page" : undefined}
        href={`${href}?tab=analysis`}
      >
        <Icon name="results" size={16} />
        {m.draft_preview_analysis()}
      </Button>
    </nav>
  {/snippet}
</ParticipantActionBar>
{#if decisionSlug}
  {@const userId = workspace.participantSession.owner.userId}
  {#key JSON.stringify([conversationSlugId, decisionSlug, userId])}
    <div class="mb-4">
      <LinkedContributionDecision
        {userId}
        {conversationSlugId}
        notificationSlugId={decisionSlug}
      />
    </div>
  {/key}
{/if}
