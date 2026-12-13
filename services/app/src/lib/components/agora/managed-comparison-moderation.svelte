<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import { postApiV1ConversationManagementComparisonsModerationList } from "#lib/api/generated/sdk.gen.js";
  import {
    changeComparisonModeration,
    type ComparisonModerationChange,
    type ComparisonModerationItem,
  } from "#lib/api/published-comparison.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import FacilitatorReports from "./facilitator-reports.svelte";
  import HighlightedRichText from "./highlighted-rich-text.svelte";
  import { managementConversationHref } from "./management-navigation.js";
  import { createModerationFeed } from "./moderation-feed.svelte.js";
  import ModerationFeedControls from "./moderation-feed-controls.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    conversationSlugId,
  }: {
    conversationSlugId: string;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const account = $derived.by(() => {
    const { userId } = session;
    return userId ? { userId } : undefined;
  });
  const feed = createModerationFeed(() => conversationSlugId);
  const query = feed.query;
  const result = $derived(feed.result);
  const rows = $derived(result?.kind === "comparisons" ? result : undefined);
  let selected = $state.raw<{
    account: NonNullable<typeof account>;
    item: ComparisonModerationItem;
    opener: HTMLElement;
    action: ComparisonModerationChange["action"];
  }>();
  const selection = $derived(
    selected?.account === account && rows ? selected : undefined,
  );
  let reason = $state("");
  let stage = $state<"review" | "saving" | "checking" | "unknown" | "failed">(
    "review",
  );
  let open = $state(false);
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const busy = $derived(stage === "saving" || stage === "checking");

  function show({
    item,
    opener,
  }: {
    item: ComparisonModerationItem;
    opener: EventTarget | null;
  }) {
    if (
      !account ||
      !(opener instanceof HTMLElement) ||
      query.isFetching ||
      query.isError
    )
      return;
    if (stage !== "unknown" || selection?.item.itemSlugId !== item.itemSlugId) {
      selected = {
        account,
        item,
        opener,
        action: item.state.kind === "moved" ? "restore" : "move",
      };
      stage = "review";
      reason = "";
    }
    open = true;
  }

  async function moderate() {
    const reviewed = selection;
    const client = session.client;
    const note = reason.trim();
    if (
      !reviewed ||
      !client ||
      !note ||
      !open ||
      (stage !== "review" && stage !== "unknown")
    )
      return;
    const { action, item, account: owner } = reviewed;
    const { queryKey } = feed;
    const active = () =>
      mounted &&
      owner === account &&
      selected === reviewed &&
      open &&
      queryKey === feed.queryKey;
    let checking = stage === "unknown";
    stage = checking ? "checking" : "saving";
    try {
      if (!checking) {
        try {
          await changeComparisonModeration({
            client,
            body: {
              conversationSlugId,
              itemSlugId: item.itemSlugId,
              action,
              reason: note,
            },
          });
        } catch (error) {
          if (!isUncertainWrite(error)) throw error;
        }
      }
      if (!active()) return;
      checking = true;
      stage = "checking";
      await cache.cancelQueries({ queryKey, exact: true });
      if (!active()) return;
      // Move and Undo can take the row out of the selected filter.
      const { data } =
        await postApiV1ConversationManagementComparisonsModerationList({
          client,
          body: { conversationSlugId, itemSlugId: item.itemSlugId },
          throwOnError: true,
        });
      if (!active()) return;
      void feed.refresh();
      const observed =
        data.kind === "comparisons"
          ? data.items.find(({ itemSlugId }) => itemSlugId === item.itemSlugId)
          : undefined;
      const confirmed =
        action === "restore"
          ? observed?.state.kind === "visible"
          : observed?.state.kind === "moved" && observed.state.reason === note;
      if (!confirmed) {
        stage = "failed";
        return;
      }
      open = false;
      stage = "review";
      void cache.invalidateQueries({
        queryKey: ["conversation-page", conversationSlugId],
      });
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      stage = checking ? "unknown" : "failed";
      if (!checking) void query.refetch();
    }
  }
</script>

<section
  class="
    mx-auto grid max-w-3xl gap-5 p-4
    md:p-10
  "
>
  {#if query.isError && !query.isFetchNextPageError && !feed.denied}
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button
      class="justify-self-start"
      variant="neutral"
      onclick={() => void query.refetch()}
    >
      {m.project_create_retry()}
    </Button>
  {/if}
  {#if rows}
    {#if rows.canEditConversation}
      <Button
        class="justify-self-start"
        variant="quiet"
        href={managementConversationHref(conversationSlugId)}
      >
        {m.draft_preview_setup()}
      </Button>
    {/if}
    <WorkspacePageHeading title={rows.title} />
    <h2 class="text-title-sm font-semibold">{m.opinion_feed_title()}</h2>
  {/if}
  {#if feed.denied || (result && !rows)}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if account}
    <ModerationFeedControls {feed} {conversationSlugId} />
    {#if rows}
      {#each rows.items as item (item.itemSlugId)}
        {@const review = feed.review(item.itemSlugId)}
        <article class="grid gap-3 rounded-xl border border-sky-lighter p-4">
          {#if review?.isSeed}<span class="text-sm text-ink-light"
              >{m.gathering_analysis_seed()}</span
            >{/if}
          <HighlightedRichText source={item.content} search={feed.search}>
            <PrioritizationItemContent content={item.content} />
          </HighlightedRichText>
          {#if item.state.kind === "moved"}
            <p>
              <strong>{m.moderation_moderated()}</strong>
              {#if item.state.reason}· {item.state.reason}{/if}
            </p>
          {/if}
          {#if review?.hasHistory}<FacilitatorReports
              {review}
              {conversationSlugId}
              onError={feed.reportError}
              refresh={feed.refresh}
            />{/if}
          {#if review?.canModerate && !feed.isQv}<Button
              class="justify-self-start"
              variant="neutral"
              aria-haspopup="dialog"
              disabled={query.isError || query.isFetching}
              onclick={(event: MouseEvent) => {
                show({ item, opener: event.currentTarget });
              }}
            >
              {item.state.kind === "moved"
                ? m.moderation_undo()
                : m.moderation_moderate()}
            </Button>{/if}
        </article>
      {/each}
      <InfiniteScroll {...feed.pager} />
    {:else if !query.isError}
      <Skeleton class="h-24 w-full rounded-xl" />
    {/if}
  {/if}
</section>

{#if selection}
  {@const opener = selection.opener}
  <EditorDialog
    bind:open
    dirty={false}
    {busy}
    guardNavigation={false}
    dir={getTextDirection()}
    headingRole="confirmation"
    title={selection.action === "restore"
      ? m.moderation_undo_confirm_title()
      : m.moderation_moderate_statement()}
    description={selection.action === "restore"
      ? m.moderation_comparison_undo_confirm_description()
      : m.moderation_comparison_moderate_effect()}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        if (opener.isConnected) {
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }
      },
    }}
    {footer}
  >
    <div class="grid gap-3">
      <PrioritizationItemContent content={selection.item.content} />
      <Field
        label={m.opinion_feed_reason()}
        bind:value={reason}
        readonly={stage !== "review"}
        inputProps={{ maxlength: 1000, required: true, dir: "auto" }}
      />
      {#if stage === "unknown" || stage === "failed"}
        <p role="status">{m.authoring_action_failed()}</p>
      {/if}
    </div>
  </EditorDialog>
{/if}

{#snippet footer(close: () => void)}
  <Button variant="neutral" disabled={busy} onclick={close}
    >{m.project_create_cancel()}</Button
  >
  {#if stage !== "failed"}
    <Button
      variant="solid"
      loading={busy}
      disabled={!reason.trim() || busy}
      onclick={moderate}
    >
      {stage === "unknown" || stage === "checking"
        ? m.project_create_check_again()
        : selection?.action === "restore"
          ? m.moderation_undo()
          : m.moderation_moderate()}
    </Button>
  {/if}
{/snippet}
