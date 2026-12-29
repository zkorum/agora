<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { type Snippet, tick } from "svelte";

  import {
    linkedSourceCatalogOptions,
    type PublishedSelection,
  } from "#lib/api/linked-draft.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    compatibleLinkedSource,
    type LinkedConversationSource,
    type LinkedConversationType,
  } from "$logic/agora/linked-conversation.js";
  import Button from "$ui/shared/button.svelte";
  import { conversationKinds } from "$ui/shared/conversation-kinds.js";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Select from "$ui/shared/select.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    projectSlugId,
    targetType,
    currentSource,
    selected,
    sourceTitle,
    clear,
    busy,
    disabled,
    onconfirm,
    oncancel,
    feedback,
    removals,
    picker,
  }: {
    projectSlugId: string;
    targetType: LinkedConversationType;
    currentSource: LinkedConversationSource | undefined;
    selected: boolean;
    sourceTitle: string | undefined;
    clear: boolean;
    busy: boolean;
    disabled: boolean;
    onconfirm: (selection: PublishedSelection | null) => void;
    oncancel: () => void;
    feedback: Snippet;
    removals: Snippet;
    picker: Snippet<[LinkedConversationSource, () => void]>;
  } = $props();

  const session = getProjectManagementSession();
  const catalog = createQuery(() => ({
    ...linkedSourceCatalogOptions({
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      locale: getDisplayLocale(),
      projectSlugId,
    }),
    enabled: !clear,
  }));
  const choices = $derived.by(() => {
    if (catalog.isError && !isTransientReadFailure(catalog.error)) return [];
    const sources = (catalog.data ?? []).filter(
      (item) =>
        item.status !== "draft" &&
        compatibleLinkedSource({
          sourceType: item.conversationType,
          targetType,
        }),
    );
    return currentSource &&
      !sources.some((item) => item.id === currentSource.id)
      ? [currentSource, ...sources]
      : sources;
  });
  let choice = $derived(currentSource?.id);
  const unchangedGathering = $derived(targetType === "gathering" && selected);
  const source = $derived(
    unchangedGathering && choice === currentSource?.id
      ? undefined
      : choices.find((item) => item.id === choice),
  );
  let picking = $state(false);
  let next = $state.raw<HTMLButtonElement | null>(null);
  const dir = $derived(getTextDirection());

  async function returnToSources() {
    picking = false;
    await tick();
    next?.focus({ preventScroll: true });
  }

  function apply() {
    if (disabled || busy) return;
    if (clear) onconfirm(null);
    else if (source) {
      if (targetType !== "gathering") picking = true;
      else
        onconfirm({
          sourceType: "gathering",
          sourceConversationSlugId: source.id,
          closeSourceOnPublish: false,
        });
    }
  }
</script>

{#if picking && source}
  {@render picker(source, () => void returnToSources())}
{:else}
  <EditorDialog
    bind:open={
      () => true,
      (open) => {
        if (!open) oncancel();
      }
    }
    {dir}
    dirty={false}
    {busy}
    title={clear ? m.linked_clear_source() : m.linked_picker_choose()}
    closeLabel={m.workspace_dialog_close()}
  >
    <div class="grid gap-3">
      {#if clear}
        <strong dir="auto"
          >{sourceTitle ?? m.linked_conversation_project_unavailable()}</strong
        >
        {@render removals()}
      {:else}
        {#if showReadRetry(catalog)}
          <ReadRetry
            message={m.authoring_action_failed()}
            loading={catalog.isFetching}
            retry={() => void catalog.refetch()}
          />
        {:else if catalog.isPending}
          <LoadingStatus label={m.selector_loading()} />
        {:else if !choices.length}
          <p role="status">{m.linked_picker_no_sources()}</p>
        {/if}
        {#if choices.length}
          <Select
            type="single"
            variant="field"
            {dir}
            label={m.linked_picker_title()}
            placeholder={m.linked_picker_choose()}
            items={choices.map((item) => ({
              value: item.id,
              disabled: unchangedGathering && item.id === currentSource?.id,
              label: item.title || m.project_workspace_activity_untitled(),
              description: conversationKinds[item.conversationType].label(),
            }))}
            bind:value={choice}
            disabled={busy || disabled}
          />
          {#if targetType === "gathering"}
            <p>{m.linked_picker_all_help()}</p>
          {/if}
        {/if}
      {/if}
      {#if !clear && targetType === "polis" && selected && choice !== currentSource?.id}
        <p>{m.linked_mapping_source_change()}</p>
      {/if}
      {@render feedback()}
    </div>
    {#snippet footer(requestClose: () => void)}
      <Button variant="neutral" disabled={busy} onclick={requestClose}
        >{m.project_create_cancel()}</Button
      >
      <Button
        bind:ref={next}
        variant="solid"
        disabled={disabled || (!clear && !source)}
        loading={busy && !picking}
        onclick={apply}
        >{clear
          ? m.linked_clear_source()
          : targetType === "gathering"
            ? m.linked_picker_apply()
            : m.auth_continue()}</Button
      >
    {/snippet}
  </EditorDialog>
{/if}
