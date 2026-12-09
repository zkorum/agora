<script lang="ts">
  import { setupPrioritizationMethod } from "#lib/api/agora/conversation-setup.js";
  import type { ParticipantConversationCard } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  let {
    conversation,
    dateFormat,
    historyTab,
  }: {
    conversation: ParticipantConversationCard;
    dateFormat: Intl.DateTimeFormat;
    historyTab?: "projects" | "activities";
  } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  const href = $derived(
    conversation.settings?.isIndexed === false
      ? undefined
      : participantConversationHref({
          projectSlug: conversation.projectSlug,
          conversationId: conversation.id,
        }) +
          (historyTab
            ? "?from=history-project" +
              (historyTab === "activities" ? "&tab=activities" : "")
            : ""),
  );
  const report = $derived(
    href && conversation.setup.conversationType === "polis"
      ? workspace.getParticipantPolisAnalysis(conversation)?.current
      : undefined,
  );
</script>

<article
  class="
    relative grid min-w-0 gap-2 rounded-xl border border-sky-lighter
    bg-sky-white p-4
    md:p-6
  "
>
  <header class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex flex-wrap items-center gap-4">
      <ConversationBadge
        kind={conversation.setup.conversationType}
        method={setupPrioritizationMethod(conversation.setup)}
      />
      <time datetime={conversation.createdAt} class="text-xs text-ink-light"
        >{dateFormat.format(Date.parse(conversation.createdAt))}</time
      >
    </div>
    <ConversationBadge status={conversation.status} />
  </header>
  <h3 dir="auto" class="text-lg font-semibold wrap-anywhere text-ink-darker">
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
        {conversation.setup.title}
      </Button>
    {:else}
      {conversation.setup.title}
    {/if}
  </h3>
  {#if conversation.setup.description}
    <p dir="auto" class="wrap-anywhere whitespace-pre-wrap text-ink-dark"
      >{conversation.setup.description}</p
    >
  {/if}
  {#if !href}
    <p class="mt-2 border-t border-sky-lighter pt-3 text-sm text-ink-light"
      >{m.participant_project_invitation()}</p
    >
  {:else if report}
    <footer
      class="
        mt-2 flex flex-wrap gap-4 border-t border-sky-lighter pt-4 text-xs
        text-ink-light
      "
    >
      <span class="flex items-center gap-1"
        ><Icon name="message" size={14} />{formatAmount(report.opinions.length)}
        <span class="sr-only">{m.prioritization_analysis_statements()}</span
        ></span
      >
      <span class="flex items-center gap-1"
        ><Icon name="people" size={14} />{formatAmount(report.participantCount)}
        <span class="sr-only">{m.authoring_participants()}</span></span
      >
    </footer>
  {/if}
</article>
