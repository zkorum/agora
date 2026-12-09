<script lang="ts">
  import { getAbortSignal } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";
  import {
    participantConversationHref,
    type ParticipantDestination,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Button from "$ui/shared/button.svelte";

  let {
    destination,
    variant = "button",
    source,
  }: {
    destination: ParticipantDestination;
    variant?: "button" | "row" | "project-card";
    source: "participant" | "workspace";
  } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  // Blob capabilities have a lifetime. Never fall back to a plain route:
  // the receiving tab may have a different workspace with the same slug.
  const previewHref = $derived.by(() => {
    if (!browser) return undefined;
    const route =
      "conversationId" in destination
        ? participantConversationHref(destination)
        : participantProjectHref(destination.projectSlug);
    try {
      const link = workspace.participantPreviewLink({ ...destination, source });
      if (!link) return undefined;
      getAbortSignal().addEventListener("abort", link.dispose, { once: true });
      return route + link.hash;
    } catch {
      return undefined;
    }
  });
</script>

<Button
  {...previewHref
    ? { href: previewHref, target: "_blank" }
    : { disabled: true }}
  variant={variant === "button" ? "neutral" : "quiet"}
  size="control"
  class={variant === "project-card"
    ? "min-h-11 justify-start gap-3 px-3 text-start whitespace-normal"
    : variant === "row"
      ? "min-h-[34px] justify-start px-1 py-0.5 text-start whitespace-normal"
      : "min-w-0 flex-[1_1_7.5rem] whitespace-normal"}
>
  <span
    class={variant === "row"
      ? "grid size-7 flex-none place-items-center rounded-md bg-sky-lightest"
      : "inline-flex shrink-0"}
  >
    <span class="icon-[lucide--external-link] size-4" aria-hidden="true"></span>
  </span>
  {variant === "project-card"
    ? m.project_conversation_actions_view()
    : m.project_workspace_view_live_page()}
</Button>
