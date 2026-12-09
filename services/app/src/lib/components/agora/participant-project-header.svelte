<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import type { ParticipantEmailPreferences } from "$state/agora/participant-onboarding.js";
  import ParticipantPageHeading from "$ui/agora/participant-page-heading.svelte";
  import type { WorkspacePageIdentity } from "$ui/agora/view-types.js";

  import ParticipantEmailPreference from "./participant-email-preference.svelte";
  import ParticipantProjectCredits from "./participant-project-credits.svelte";
  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let {
    project,
    title,
    emailPreferences,
    conversationId,
    activity,
    creditsSource = "participant-header",
    badges,
    description,
  }: {
    project: ParticipantProject;
    title: string;
    emailPreferences: ParticipantEmailPreferences;
    conversationId?: string;
    activity?: WorkspacePageIdentity["activity"];
    creditsSource?: "participant-header" | "preview";
    badges?: Snippet;
    description?: Snippet;
  } = $props();
  const observeTitle = getWorkspaceTitleObserver();
</script>

<header class="grid min-w-0 grid-cols-1 gap-4">
  <div class="grid min-w-0 gap-2">
    <ParticipantPageHeading
      {title}
      {badges}
      coverImageSrc={project.headerBackgroundImageSrc}
      titleRegionAttachment={observeTitle({ title, activity })}
    >
      {#snippet titleAction()}
        <ParticipantEmailPreference
          preferences={emailPreferences}
          projectSlug={project.projectSlug}
          {conversationId}
          {title}
        />
      {/snippet}
    </ParticipantPageHeading>
    {@render description?.()}
  </div>
  <ParticipantProjectCredits credits={project.credits} source={creditsSource} />
</header>
