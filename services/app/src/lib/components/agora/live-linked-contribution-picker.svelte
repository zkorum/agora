<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import {
    linkedContributionOptions,
    pinLinkedSelection,
    type PublishedSelection,
    unloadedResponsePins,
    withLinkedContributions,
  } from "#lib/api/linked-draft.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type {
    LinkedConversationSource,
    LinkedConversationType,
    LinkedSourceSelection,
  } from "$logic/agora/linked-conversation.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import LinkedConversationPicker from "./linked-conversation-picker.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    projectSlugId,
    source,
    targetType,
    selection,
    requireChange = false,
    pending,
    onconfirm,
    oncancel,
    children,
  }: {
    projectSlugId: string;
    source: LinkedConversationSource;
    targetType: Exclude<LinkedConversationType, "gathering">;
    selection?: PublishedSelection;
    requireChange?: boolean;
    pending: boolean;
    onconfirm:
      | ((selection: PublishedSelection) => Promise<boolean | undefined>)
      | undefined;
    oncancel: () => void;
    children: Snippet;
  } = $props();

  const session = getProjectManagementSession();
  const query = createInfiniteQuery(() =>
    linkedContributionOptions({
      onSessionError: session.reportSessionError,
      client: session.client,
      getUserId: () => session.userId,
      locale: getDisplayLocale(),
      projectSlugId,
      sourceConversationSlugId: source.id,
      sourceType: source.conversationType,
    }),
  );
  const unavailable = $derived(hasHttpStatus(query.error, [401, 403, 404]));
  const pages = $derived(query.data?.pages ?? []);
  const activity = $derived(withLinkedContributions({ source, pages }));
  const unloadedResponseIds = $derived(
    new Set(
      unloadedResponsePins({
        pages,
        previous: selection,
        hasMore: query.hasNextPage,
      }).map((pin) => pin.sourceVersion),
    ),
  );
  const link = $derived(
    selection
      ? {
          sourceId: source.id,
          selection: "specific" as const,
          selectedIds: (selection.sourceType === "gathering"
            ? (selection.selectedResponses ?? [])
            : selection.selectedOpinions
          ).map((pin) => pin.sourceVersion),
          reviews: [],
          closeSourceOnPublish: selection.closeSourceOnPublish ?? false,
        }
      : undefined,
  );

  async function confirmSelection(choice: LinkedSourceSelection) {
    const saved = await onconfirm?.(
      pinLinkedSelection({
        source,
        pages,
        selectedIds: choice.selectedIds ?? [],
        closeSourceOnPublish: selection?.closeSourceOnPublish ?? false,
        previous: selection,
        targetType,
        hasMore: query.hasNextPage,
      }),
    );
    if (saved === false) await query.refetch();
    return saved;
  }
</script>

{#if pages.length && (!query.isError || isTransientReadFailure(query.error))}
  <LinkedConversationPicker
    sources={[activity.source]}
    {targetType}
    {link}
    {pending}
    live={{
      analysis: activity.analysis,
      generationCheck: children,
      unloadedResponseIds,
      requireChange,
      more: query.hasNextPage,
      loading: query.isFetching,
      loadingMore: query.isFetchingNextPage,
      failed: query.isFetchNextPageError,
      retryRefresh: query.isRefetchError
        ? () => void query.refetch()
        : undefined,
      loadMore: () => query.fetchNextPage({ cancelRefetch: false }),
    }}
    mode={{
      kind: "follow-up",
      sourceId: source.id,
      onconfirm: onconfirm && confirmSelection,
      oncancel,
    }}
  />
{:else}
  <EditorDialog
    open
    dirty={false}
    onLocalClose={oncancel}
    title={m.linked_picker_title()}
    description={unavailable ? undefined : source.title}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
  >
    {#if unavailable}
      <p role="alert">{m.linked_conversation_project_unavailable()}</p>
    {:else if showReadRetry(query)}
      <p role="alert">{m.authoring_action_failed()}</p>
      <Button
        variant="neutral"
        loading={query.isFetching}
        onclick={() => void query.refetch()}>{m.auth_retry()}</Button
      >
    {:else}
      <div
        role="progressbar"
        aria-label={m.linked_picker_title()}
        class="grid gap-3"
      >
        {#each ["w-2/3", "w-1/2", "w-3/4"] as width (width)}
          <div class="grid gap-2 rounded-xl border border-sky-lighter p-4">
            <Skeleton class={width} />
            <Skeleton class="w-5/6" />
          </div>
        {/each}
      </div>
    {/if}
  </EditorDialog>
{/if}
