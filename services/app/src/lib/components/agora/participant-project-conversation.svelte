<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import type { ConversationViewKind } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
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
    invitationOnly,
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
    invitationOnly: boolean;
    stats?: { opinionCount: number; participantCount: number };
    shareConversationSlugId: string | undefined;
    translationControl?: Snippet;
    actions: Snippet;
  } = $props();
</script>

<article
  class="
    relative grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-sky-lighter
    bg-sky-white p-4
    md:p-6
  "
>
  <h3
    dir="auto"
    class="row-start-2 text-lg font-semibold wrap-anywhere text-ink-darker"
  >
    {#if href}
      <Button
        {href}
        variant="unstyled"
        class="
          cursor-pointer rounded-sm text-start
          after:absolute after:inset-0 after:rounded-xl
          hover:underline
          focus-visible:after:outline-2 focus-visible:after:outline-primary-base
        "
      >
        {title}
      </Button>
    {:else}
      {title}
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
  {#if description}
    <p dir="auto" class="wrap-anywhere whitespace-pre-wrap text-ink-dark"
      >{description}</p
    >
  {/if}
  {@render translationControl?.()}
  {#if invitationOnly}
    <p class="mt-2 border-t border-sky-lighter pt-3 text-sm text-ink-light"
      >{m.participant_project_invitation()}</p
    >
  {:else if stats ?? shareConversationSlugId}
    <footer
      class="
        @container/action-bar mt-2 flex flex-wrap items-center gap-x-4 gap-y-1
        border-t border-sky-lighter pt-2 text-xs text-ink-light
      "
    >
      {#if stats}
        <span class="flex items-center gap-1"
          ><Icon name="message" size={14} />{formatAmount(stats.opinionCount)}
          <span class="sr-only">{m.prioritization_analysis_statements()}</span
          ></span
        >
        <span class="flex items-center gap-1"
          ><Icon name="people" size={14} />{formatAmount(
            stats.participantCount,
          )}
          <span class="sr-only">{m.authoring_participants()}</span></span
        >
      {/if}
      {#if shareConversationSlugId}
        <div
          class="
            relative z-1 ms-auto flex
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
