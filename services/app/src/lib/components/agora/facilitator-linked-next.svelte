<script lang="ts">
  import { onDestroy, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import {
    facilitatorLinkedNextOptions,
    initialSelectionWithoutChoices,
    type LinkedConversationSource,
    type LinkedSourceSelection,
  } from "$logic/agora/linked-conversation.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import LinkedConversationNext from "$ui/agora/linked-conversation-next.svelte";
  import type { LinkedConversationPickerOpening } from "$ui/agora/view-types.js";

  import LinkedConversationPicker from "./linked-conversation-picker.svelte";

  let {
    projectSlug,
    anchorId,
    context,
    sources,
  }: {
    projectSlug: string;
    anchorId: string;
    context: "project" | "activity";
    sources: readonly LinkedConversationSource[];
  } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  const options = $derived(
    facilitatorLinkedNextOptions({
      sources,
      anchorId,
      context,
    }),
  );
  let dismissed = $state(false);
  let failed = $state(false);
  let working = $state(false);
  let opening = $state.raw<LinkedConversationPickerOpening>();
  let active = true;
  const unavailable = $derived(
    working ||
      navigating.type !== null ||
      workspace.isCreatingConversationDraft ||
      workspace.isPublishingConversationDraft ||
      workspace.isSavingConversationDraftSettings ||
      workspace.isUpdatingCreatedConversation,
  );
  onDestroy(() => {
    active = false;
  });
  function stillHere({ slug, id }: { slug: string; id: string }) {
    return (
      active &&
      projectSlug === slug &&
      anchorId === id &&
      navigating.type === null
    );
  }

  function dismiss(event: MouseEvent) {
    const opener =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget
            .closest("section")
            ?.parentElement?.closest("article, section")
            ?.querySelector<HTMLElement>(
              context === "activity" ? "button" : "a[href],h2",
            )
        : undefined;
    if (opener?.matches("h2")) opener.tabIndex = -1;
    opener?.focus({ preventScroll: true });
    dismissed = true;
    failed = false;
  }

  function cancel() {
    const opener = opening?.opener;
    opening = undefined;
    opener?.focus({ preventScroll: true });
  }
  async function createDraft({
    input,
    selection,
  }: {
    input: LinkedConversationPickerOpening;
    selection?: LinkedSourceSelection;
  }) {
    if (unavailable) return false;
    const { option } = input;
    failed = false;
    const slug = projectSlug;
    const startedFrom = anchorId;
    const origin = page.url.href;
    // Recheck the saved workspace: the source or its follow-ups may have
    // changed since this suggestion was displayed.
    working = true;
    try {
      if (!(await workspace.reloadConversationOrder(slug))) {
        failed = true;
        return false;
      }
      if (!stillHere({ slug, id: startedFrom })) return false;
      const currentSources = workspace.getLinkedConversationSources(slug);
      const current = facilitatorLinkedNextOptions({
        sources: currentSources,
        anchorId: startedFrom,
        context,
      }).find(
        (item) =>
          item.sourceId === option.sourceId &&
          item.targetType === option.targetType,
      );
      if (!current || (selection && selection.sourceId !== current.sourceId))
        return false;
      if (!selection) {
        const source = currentSources.find(
          (row) => row.id === current.sourceId,
        );
        if (!source) return false;
        selection = initialSelectionWithoutChoices({
          source,
          targetType: current.targetType,
        });
        // The source may have gained rows during the refresh.
        if (!selection) {
          opening = input;
          return false;
        }
      }
      const draft = await workspace.createConversationDraft({
        projectSlug: slug,
        conversationType: current.targetType,
        sourceSelection: selection,
      });
      if (!draft) {
        failed = true;
        return false;
      }
      // Creating a draft can replace the last card's suggestion (and this
      // component). Leave the picker before navigating; never leave a page
      // the facilitator already navigated away from.
      opening = undefined;
      await tick();
      if (page.url.href === origin && navigating.type === null)
        await goto(
          localizeHref(
            resolve("/(agora)/project/[projectSlug]/draft/[draftId]", {
              projectSlug: slug,
              draftId: draft.id,
            }),
          ),
        );
      return true;
    } catch {
      failed = true;
      return false;
    } finally {
      working = false;
    }
  }
  function start(input: LinkedConversationPickerOpening) {
    if (unavailable) return;
    failed = false;
    const source = sources.find((row) => row.id === input.option.sourceId);
    if (!source) {
      failed = true;
      return;
    }
    if (
      initialSelectionWithoutChoices({
        source,
        targetType: input.option.targetType,
      })
    )
      void createDraft({ input });
    else opening = input;
  }
</script>

{#if options.length > 0 && !dismissed}
  <div class={context === "activity" ? "mt-4" : undefined}>
    <LinkedConversationNext
      suggestions={options}
      headingLevel={context === "project" ? 4 : 2}
      disabled={unavailable}
      oncreate={start}
      ondismiss={dismiss}
    />
    {#if failed}
      <p role="alert" class="text-sm text-red-darkest"
        >{m.linked_next_open_failed()}</p
      >
    {/if}
  </div>
{/if}
{#if opening}
  <LinkedConversationPicker
    {sources}
    targetType={opening.option.targetType}
    link={undefined}
    pending={unavailable}
    mode={{
      kind: "follow-up",
      sourceId: opening.option.sourceId,
      onconfirm: (selection: LinkedSourceSelection) =>
        opening ? createDraft({ input: opening, selection }) : false,
      oncancel: cancel,
    }}
  />
{/if}
