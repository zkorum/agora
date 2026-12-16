<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { draftActivityKey } from "$logic/agora/linked-conversation.js";
  import LinkedConversationCredit from "$ui/agora/linked-conversation-credit.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import CreateActivityDraft from "./create-activity-draft.svelte";
  import { createLinkedConversationCatalog } from "./linked-conversation-catalog.svelte.js";
  import { projectConversationCredit } from "./project-conversation-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectSlugId,
    anchorId: anchorSlugId,
    draft = false,
    title,
    description,
    actions,
    children,
    disabled = false,
  }: {
    projectSlugId: string;
    anchorId: string;
    draft?: boolean;
    title: string;
    description?: string | null;
    actions?: Snippet;
    children?: Snippet;
    disabled?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  const query = createLinkedConversationCatalog(() => projectSlugId);
  const catalog = $derived(query.sources);
  const anchorId = $derived(
    draft ? draftActivityKey(anchorSlugId) : anchorSlugId,
  );
  const credit = $derived.by(() => {
    const conversation = catalog?.find((row) => row.id === anchorId);
    if (!conversation?.linkedConversation) return;
    const sourceId = conversation.linkedConversation.sourceId;
    const liveSource = catalog?.find((row) => row.id === sourceId);
    return projectConversationCredit({ conversation, liveSource });
  });
</script>

<Panel appearance="activity-summary">
  <div class="grid min-w-0 gap-4">
    <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div class="grid min-w-0 gap-1">
        <WorkspacePageHeading {title} />
        {#if credit}
          <LinkedConversationCredit
            {credit}
            targetTitle={title}
            compact
            dir={getTextDirection()}
          />
        {/if}
      </div>
      {@render actions?.()}
    </div>
    {#if description}
      <RichTextDisplay html={description} />
    {/if}
    {@render children?.()}
    {#if catalog && session.userId}
      {#key `${session.userId}:${projectSlugId}:${anchorId}`}
        <CreateActivityDraft
          userId={session.userId}
          {projectSlugId}
          {anchorId}
          {catalog}
          {disabled}
          context="activity"
        />
      {/key}
    {:else if query.isPending}
      <Skeleton class="h-8 w-full rounded-lg" />
    {/if}
    {#if query.isError}
      <div class="flex flex-wrap items-center gap-2 text-sm" role="status">
        <p>{m.linked_picker_title()}: {m.authoring_action_failed()}</p>
        <Button
          variant="neutral"
          size="sm"
          loading={query.isFetching}
          onclick={() => void query.refetch()}>{m.auth_retry()}</Button
        >
      </div>
    {/if}
  </div>
</Panel>
