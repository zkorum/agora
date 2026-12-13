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
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type {
    LinkedConversationSource,
    LinkedConversationType,
    LinkedSourceSelection,
  } from "$logic/agora/linked-conversation.js";
  import Button from "$ui/shared/button.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import LinkedConversationPicker from "./linked-conversation-picker.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    projectManagementSlugId,
    source,
    targetType,
    selection,
    requireChange = false,
    pending,
    onconfirm,
    oncancel,
    children,
  }: {
    projectManagementSlugId: string;
    source: LinkedConversationSource;
    targetType: Exclude<LinkedConversationType, "gathering">;
    selection?: PublishedSelection;
    requireChange?: boolean;
    pending: boolean;
    onconfirm: (selection: PublishedSelection) => Promise<boolean | undefined>;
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
      projectManagementSlugId,
      sourceConversationSlugId: source.id,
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
</script>

{#if pages.length && (!query.isError || isTransientReadFailure(query.error))}
  <LinkedConversationPicker
    sources={[activity]}
    {targetType}
    {link}
    {pending}
    live={{
      generationCheck: children,
      unloadedResponseIds,
      requireChange,
      more: query.hasNextPage,
      loading: query.isFetching,
      failed: query.isFetchNextPageError,
      retryRefresh: query.isRefetchError
        ? () => void query.refetch()
        : undefined,
      loadMore: () => query.fetchNextPage({ cancelRefetch: false }),
    }}
    mode={{
      kind: "follow-up",
      sourceId: source.id,
      onconfirm: async (choice: LinkedSourceSelection) => {
        const saved = await onconfirm(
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
      },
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
    {:else if query.isError}
      <p role="alert">{m.authoring_action_failed()}</p>
      <Button variant="neutral" onclick={() => void query.refetch()}
        >{m.auth_retry()}</Button
      >
    {:else}
      <Spinner />
    {/if}
  </EditorDialog>
{/if}
