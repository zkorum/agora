<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import {
    linkedOpinionOptions,
    type LinkedOpinionScope,
  } from "#lib/api/linked-opinion.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import OpinionCardBody from "$ui/agora/opinion-card-body.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import AbuseMenu from "./abuse-menu.svelte";
  import OpinionReading from "./opinion-reading.svelte";
  import StatementRemovalButton from "./statement-removal-button.svelte";

  let {
    client,
    userId,
    locale,
    conversationSlugId,
    opinionSlugId,
    publicSlug,
  }: LinkedOpinionScope & { publicSlug: string | undefined } = $props();
  const headingId = $props.id();
  const query = createQuery(() =>
    linkedOpinionOptions({
      client,
      userId,
      locale,
      conversationSlugId,
      opinionSlugId,
    }),
  );
  const opinion = $derived(
    !query.isError || isTransientReadFailure(query.error)
      ? query.data
      : undefined,
  );
  const identity = $derived.by((): StatementIdentity | undefined => {
    if (!opinion) return undefined;
    if (opinion.isSeed) return { kind: "seed" };
    if (!opinion.username) return { kind: "deleted-account" };
    return {
      kind: "submitted",
      participant: { username: opinion.username },
      createdAt: Date.parse(opinion.createdAt),
    };
  });

  function focusDestination(node: HTMLElement) {
    // A slow read should not take focus from a control the reader is using.
    if (document.activeElement !== document.body) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "center" });
  }
</script>

<section class="grid min-w-0 gap-3" aria-labelledby={headingId}>
  <h2
    id={headingId}
    data-statement-return
    tabindex="-1"
    class="text-lg font-semibold">{m.authoring_statement()}</h2
  >
  {#if opinion && identity}
    <article
      data-linked-opinion
      id={`statement-${opinion.opinionSlugId}`}
      tabindex="-1"
      aria-labelledby={headingId}
      class="
        rounded-xl border border-sky-lighter bg-sky-white p-4
        focus-visible:outline-2 focus-visible:outline-primary-base
      "
      {@attach focusDestination}
    >
      <OpinionReading item={opinion} {conversationSlugId} {locale}>
        {#snippet children(html: string, control: Snippet)}
          <StatementCardHeader {identity} edited={opinion.isEdited}>
            {#snippet actions()}
              <AbuseMenu
                {publicSlug}
                target={{
                  kind: "opinion",
                  conversationSlugId,
                  opinionSlugId: opinion.opinionSlugId,
                  sourceVersion: opinion.displayContent.sourceVersion,
                }}
                username={opinion.isSeed ? undefined : opinion.username}
                displayedText={html}
              />
            {/snippet}
          </StatementCardHeader>
          {#if opinion.moderation.status === "moderated"}
            <p class="mb-2 text-sm font-medium">{m.moderation_moderated()}</p>
          {/if}
          <OpinionCardBody {html} />
          {@render control()}
        {/snippet}
      </OpinionReading>
      {#if userId && !opinion.isSeed && opinion.management?.canDelete && opinion.displayContent.sourceVersion}
        <StatementRemovalButton
          body={{
            conversationSlugId,
            expectedViewerId: userId,
            sourceVersion: opinion.displayContent.sourceVersion,
            target: { kind: "opinion", opinionSlugId: opinion.opinionSlugId },
          }}
          content={opinion.opinion}
        />
      {/if}
    </article>
  {/if}
  {#if showReadRetry(query)}
    <div class="grid justify-items-start gap-2">
      <p role="status">{m.participant_statement_load_error()}</p>
      <Button
        variant="neutral"
        size="control"
        loading={query.isFetching}
        onclick={() => void query.refetch()}>{m.auth_retry()}</Button
      >
    </div>
  {:else if opinion === null || opinionSlugId === undefined}
    <p
      tabindex="-1"
      role="status"
      class="text-ink-light"
      {@attach focusDestination}>{m.participant_statement_unavailable()}</p
    >
  {:else if !opinion}
    <div
      role="status"
      class="grid gap-3 rounded-xl border border-sky-lighter p-4"
    >
      <span class="sr-only">{m.participant_conversation_loading()}</span>
      <Skeleton class="h-4 w-48 max-w-full" />
      <Skeleton class="h-4 w-4/5" />
    </div>
  {/if}
</section>
