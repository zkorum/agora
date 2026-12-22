<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import type { ConversationViewKind } from "$ui/agora/view-types.js";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import CollectionPrimaryLink from "$ui/shared/collection-primary-link.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import ParticipantShareControl from "./participant-share-control.svelte";

  let {
    title,
    description,
    kind,
    method,
    status,
    createdAt,
    dateFormat,
    href,
    stats,
    shareConversationSlugId,
    translationControl,
    actions,
  }: {
    title: string;
    description: string;
    kind: ConversationViewKind;
    method?: PrioritizationMethod;
    status: "open" | "closed";
    createdAt: string;
    dateFormat: Intl.DateTimeFormat;
    href?: string;
    stats?: { opinionCount: number; participantCount: number };
    shareConversationSlugId: string | undefined;
    translationControl?: Snippet;
    actions: Snippet;
  } = $props();
</script>

<article
  class="
    relative isolate grid min-w-0 grid-cols-1 gap-2 rounded-xl border
    border-sky-lighter bg-sky-white p-4
    md:p-6
  "
>
  <h3 class="row-start-2 text-lg font-semibold wrap-anywhere text-ink-darker">
    {#if href}
      <CollectionPrimaryLink {href} variant="card">
        <bdi class="min-w-0">{title}</bdi>
      </CollectionPrimaryLink>
    {:else}
      <bdi>{title}</bdi>
    {/if}
  </h3>
  <header class="row-start-1 flex flex-wrap items-center gap-2 wrap-anywhere">
    <div
      class="
        flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2
        [&>span]:max-w-full [&>span]:whitespace-normal
      "
    >
      <ConversationBadge {kind} {method} />
      <time datetime={createdAt} class="text-xs text-ink-light"
        >{dateFormat.format(Date.parse(createdAt))}</time
      >
    </div>
    <div
      class="
        ms-auto flex max-w-full items-center gap-2
        [&>span]:min-w-0 [&>span]:whitespace-normal
      "
    >
      <ConversationBadge {status} />
      <div class="relative z-1 -my-2 flex shrink-0">{@render actions()}</div>
    </div>
  </header>
  {#if !href}
    <p
      class="
        flex items-center gap-2 text-sm font-medium wrap-anywhere text-ink-dark
      "
    >
      <span class="icon-[lucide--link-2-off] size-4 shrink-0" aria-hidden="true"
      ></span>
      {m.participant_project_invitation()}
    </p>
  {/if}
  {#if description}
    <div dir="auto" class="text-ink-dark">
      <ExpandableText text={description} lines={3} />
    </div>
  {/if}
  <div
    class="
      contents
      [&_:is(button,iframe)]:relative [&_:is(button,iframe)]:z-1
    "
  >
    {@render translationControl?.()}
  </div>
  {#if href && (stats ?? shareConversationSlugId)}
    <footer
      class="
        @container/action-bar pointer-events-none z-1 mt-2 flex flex-wrap
        items-center gap-x-4 gap-y-1 border-t border-sky-lighter pt-2 text-xs
        text-ink-light
      "
    >
      {#if stats}
        <span class="flex items-center gap-1"
          ><Icon name="message" size={14} /><AnimatedAmount
            amount={stats.opinionCount}
            scope={href}
          />
          <span class="sr-only">{m.prioritization_analysis_statements()}</span
          ></span
        >
        <span class="flex items-center gap-1"
          ><Icon name="people" size={14} /><AnimatedAmount
            amount={stats.participantCount}
            scope={href}
          />
          <span class="sr-only">{m.authoring_participants()}</span></span
        >
      {/if}
      {#if shareConversationSlugId}
        <div
          class="
            pointer-events-auto ms-auto flex
            [&>button]:min-w-11
          "
        >
          <ParticipantShareControl
            conversationSlugId={shareConversationSlugId}
            {title}
          />
        </div>
      {/if}
    </footer>
  {/if}
</article>
