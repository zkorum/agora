<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";

  import { refreshConversationView } from "#lib/api/activity-report-cache.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";

  import ConversationSetupSummary from "./conversation-setup-summary.svelte";
  import { getManagementToolbar } from "./management-toolbar.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectSlugId,
    conversationSlugId,
    title,
    description,
    kind,
    method,
    status,
    analysisActive,
    background,
  }: {
    projectSlugId: string;
    conversationSlugId: string;
    title: string;
    description: string | null | undefined;
    kind: ConversationViewKind;
    method?: PrioritizationMethod;
    status: "open" | "closed";
    analysisActive: boolean;
    background: boolean;
  } = $props();
  const toolbar = getManagementToolbar();
  const cache = useQueryClient();
  function refresh() {
    return refreshConversationView({
      cache,
      conversationSlugId,
      audience: "management",
    });
  }
</script>

<!-- A hidden Setup heading must not take over the active tab's scroll title. -->
{#if analysisActive}
  <WorkspacePageHeading {title} onrefresh={refresh} />
{:else if !background}
  <ConversationSetupSummary
    {projectSlugId}
    anchorId={conversationSlugId}
    {title}
    {description}
    {kind}
    {method}
    {status}
    onrefresh={refresh}
    settingsHref={toolbar.settingsHref}
  />
{/if}
