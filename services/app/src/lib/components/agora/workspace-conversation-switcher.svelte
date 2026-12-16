<script lang="ts">
  import {
    createQuery,
    matchQuery,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onMount } from "svelte";
  import { createSubscriber } from "svelte/reactivity";

  import { gatheringDraftQuery } from "#lib/api/gathering-draft.js";
  import type { PostApiV1ConversationManagementResolveData } from "#lib/api/generated/types.gen.js";
  import { managementConversationMethodOptions } from "#lib/api/management-conversation-method.js";
  import { mappingDraftQuery } from "#lib/api/mapping-draft.js";
  import { prioritizingDraftQuery } from "#lib/api/prioritizing-draft.js";
  import { projectManagementNavigationOptions } from "#lib/api/project-management-navigation.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import { conversationKinds } from "$ui/agora/conversation-kinds.js";
  import { prioritizationMethodLabel } from "$ui/agora/prioritization-method.js";
  import WorkspaceSwitcher from "$ui/agora/workspace-switcher.svelte";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    managementConversationHref,
    managementDraftHref,
  } from "./management-navigation.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { workspaceSwitcherDescription } from "./workspace-switcher-description.js";

  let {
    target,
    dir,
  }: {
    target:
      | { draftSlugId: string }
      | PostApiV1ConversationManagementResolveData["body"];
    dir: "ltr" | "rtl";
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const scope = $derived({
    client: session.client,
    getUserId: () => session.userId,
    onSessionError: session.reportSessionError,
    locale: getDisplayLocale(),
  });

  // The page already resolves the bookmark. Observe that exact signed read
  // without starting speculative method probes or keeping editors active.
  const resolutions = $derived.by(() => {
    if ("conversationSlugId" in target)
      return [
        managementConversationMethodOptions({ ...scope, body: target })
          .queryKey,
      ];
    const draft = { ...scope, draftSlugId: target.draftSlugId };
    return [
      mappingDraftQuery(draft).queryKey,
      gatheringDraftQuery(draft).queryKey,
      prioritizingDraftQuery({ scope: draft }).queryKey,
    ];
  });
  const subscribe = $derived.by(() => {
    // createSubscriber can release the listener a microtask after teardown.
    // Cache events from the next route must not read the previous route's runes.
    const keys = resolutions;
    return createSubscriber((update) =>
      cache.getQueryCache().subscribe(({ type, query }) => {
        if (
          (type === "updated" || type === "removed") &&
          keys.some((queryKey) => matchQuery({ queryKey, exact: true }, query))
        )
          update();
      }),
    );
  });
  const projectSlugId = $derived.by(() => {
    subscribe();
    for (const key of resolutions) {
      const state = cache.getQueryState(key);
      if (!state?.data || (state.error && !isTransientReadFailure(state.error)))
        continue;
      const result = state.data;
      if (result === "unavailable") continue;
      if ("method" in result) return result.projectSlugId;
      if (result.kind === "draft") return result.draft.projectSlugId;
    }
    return undefined;
  });
  const navigation = createQuery(() =>
    projectManagementNavigationOptions({ ...scope, projectSlugId }),
  );
  const project = $derived(
    projectSlugId &&
      (!navigation.isError || isTransientReadFailure(navigation.error))
      ? navigation.data
      : undefined,
  );
  // The sidebar list may not include a newly-created or bookmarked project.
  const toolbar = getManagementToolbar();
  onMount(
    toolbar.register({
      projectTitle: (id) => (id === projectSlugId ? project?.title : undefined),
    }),
  );
  const items = $derived.by(() => {
    if (!project) return [];
    const managing = project.access === "managing";
    return project.conversations.map((card, index) => {
      const method = card.prioritizationMethod
        ? prioritizationMethodLabel(card.prioritizationMethod)
        : conversationKinds[card.conversationType].label();
      const status =
        card.status === "draft"
          ? m.project_workspace_activity_draft()
          : card.status === "closed"
            ? m.conversation_status_closed()
            : m.conversation_status_open();
      const href =
        card.status === "draft"
          ? managementDraftHref(card.draftSlugId)
          : managementConversationHref(
              card.conversationSlugId,
              managing ? undefined : "moderation",
            );
      return {
        value: href,
        href,
        label: card.title.trim() || m.project_workspace_activity_untitled(),
        description: workspaceSwitcherDescription({
          index,
          details: [method, status],
        }),
        kind: card.conversationType,
        method: card.prioritizationMethod,
        current:
          card.status === "draft"
            ? "draftSlugId" in target && target.draftSlugId === card.draftSlugId
            : "conversationSlugId" in target &&
              target.conversationSlugId === card.conversationSlugId,
      };
    });
  });
  const current = $derived(items.find((item) => item.current));
  const showRetry = $derived(projectSlugId && showReadRetry(navigation));
</script>

{#if project && current}
  <WorkspaceSwitcher
    {current}
    {dir}
    heading={project.title}
    popupLabel={m.project_create_conversations()}
    triggerLabel={m.project_workspace_switch_conversation({
      title: current.label,
    })}
    {items}
  >
    {#snippet icon(item: (typeof items)[number])}
      <ConversationBadge kind={item.kind} method={item.method} variant="icon" />
    {/snippet}
  </WorkspaceSwitcher>
{:else if projectSlugId && navigation.isPending && !showRetry}
  <Skeleton class="h-8 w-11 shrink-0" />
{/if}
{#if showRetry}
  <Button
    size="sm"
    variant="quiet"
    class="max-md:size-10 max-md:shrink-0 max-md:px-2"
    aria-label={`${m.project_create_conversations()} · ${m.project_create_retry()}`}
    title={m.project_create_retry()}
    loading={navigation.isFetching}
    onclick={() => void navigation.refetch()}
  >
    {#if !navigation.isFetching}
      <span
        class="
          icon-[lucide--refresh-cw] size-5
          md:hidden
        "
        aria-hidden="true"
      ></span>
    {/if}
    <span class="max-md:sr-only">{m.project_create_retry()}</span>
  </Button>
{/if}
