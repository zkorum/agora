<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import type { ParticipantEmailPreferences } from "$state/agora/participant-onboarding.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import type { WorkspacePageIdentity } from "$ui/agora/view-types.js";
  import ExpandableText from "$ui/shared/expandable-text.svelte";

  import ParticipantProjectHeader from "./participant-project-header.svelte";

  let {
    id,
    project,
    emailPreferences,
    conversationId,
    title,
    activity,
    status,
    description: text,
    creditsSource,
    capture,
    children,
  }: {
    id: string;
    project: ParticipantProject;
    emailPreferences: ParticipantEmailPreferences;
    conversationId: string;
    title: string;
    activity: NonNullable<WorkspacePageIdentity["activity"]>;
    status: "open" | "closed";
    description: string;
    creditsSource: "participant-header" | "preview";
    capture: (event: MouseEvent) => void;
    children: Snippet;
  } = $props();
</script>

<article
  {id}
  onclickcapture={capture}
  class="
    mx-auto w-full max-w-240 min-w-0 px-4 pt-4 pb-12 text-ink-dark
    sm:px-6 sm:pt-6
    lg:px-10 lg:pt-10
  "
>
  <div class="mb-5">
    <ParticipantProjectHeader
      {project}
      {title}
      {activity}
      {creditsSource}
      {emailPreferences}
      {conversationId}
    >
      {#snippet badges()}
        <div class="flex flex-wrap items-center justify-between gap-2">
          <ConversationBadge {...activity} />
          <ConversationBadge {status} />
        </div>
      {/snippet}
      {#snippet description()}
        {#if text}
          <div dir="auto" class="text-ink-light"
            ><ExpandableText {text} lines={3} /></div
          >
        {/if}
      {/snippet}
    </ParticipantProjectHeader>
  </div>
  {@render children()}
</article>
