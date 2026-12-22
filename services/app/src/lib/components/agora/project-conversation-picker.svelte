<script lang="ts">
  import { type Snippet, tick, untrack } from "svelte";

  import { type DraftType, draftTypes } from "#lib/api/agora/projects.js";
  import type {
    LinkedDraftSource,
    PublishedSelection,
  } from "#lib/api/linked-draft.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    compatibleLinkedSource,
    type LinkedCatalogSource,
    type LinkedConversationSource,
  } from "$logic/agora/linked-conversation.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import ConversationIllustration from "$ui/agora/conversation-illustration.svelte";
  import { conversationKinds } from "$ui/agora/conversation-kinds.js";
  import Button from "$ui/shared/button.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Select from "$ui/shared/select.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";

  import EditorDialog from "./editor-dialog.svelte";

  let {
    open = $bindable(),
    direction,
    loadingSources,
    sources,
    initialSourceId,
    initialType,
    submit,
    picker,
    retrySources,
  }: {
    open: boolean;
    direction: "ltr" | "rtl";
    loadingSources: boolean;
    sources: readonly LinkedCatalogSource[];
    initialSourceId?: string;
    initialType?: DraftType;
    submit: (
      target: DraftType,
      source?: LinkedDraftSource,
    ) => Promise<boolean | undefined>;
    picker: Snippet<
      [
        LinkedConversationSource,
        "polis" | "prioritizing",
        (selection: PublishedSelection) => Promise<boolean | undefined>,
        () => void,
      ]
    >;
    retrySources: { loading: boolean; retry: () => void } | undefined;
  } = $props();

  const id = $props.id();
  let selected = $state(untrack(() => initialType));
  let sourceId = $state(untrack(() => initialSourceId));
  const source = $derived(sources.find((item) => item.id === sourceId));
  const availableItems = $derived(
    sources.map((item) => ({
      value: item.id,
      label: item.title,
      conversationType: item.conversationType,
      description: `${conversationKinds[item.conversationType].label()} · ${
        item.status === "draft"
          ? m.project_workspace_activity_draft()
          : item.status === "open"
            ? m.conversation_status_open()
            : m.conversation_status_closed()
      }`,
    })),
  );
  // Keep a vanished selection visible and clearable. Do not silently create an
  // unlinked activity if the selected source disappears while the form is open.
  const items = $derived(
    sourceId && !source
      ? [
          ...availableItems,
          {
            value: sourceId,
            label: m.linked_conversation_project_unavailable(),
            conversationType: undefined,
            disabled: true,
          },
        ]
      : availableItems,
  );
  type SourceItem = (typeof items)[number];
  let failed = $state(false);
  let submitting = $state(false);
  let choosing = $state.raw<{
    sourceId: string;
    targetType: "polis" | "prioritizing";
  }>();
  const choosingSource = $derived(
    sources.find((item) => item.id === choosing?.sourceId),
  );
  let createButton = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  let sourceTrigger = $state.raw<HTMLButtonElement | null>(null);

  function restoreRetryFocus() {
    if (
      open &&
      !retrySources &&
      !loadingSources &&
      document.getElementById(`${id}-retry`)?.contains(document.activeElement)
    )
      void focusRecoveredSources();
  }
  $effect.pre(restoreRetryFocus);

  async function focusRecoveredSources() {
    await tick();
    if (!open || choosing || submitting) return;
    const form = document.getElementById(id);
    const control =
      sourceTrigger ??
      form?.querySelector<HTMLInputElement>(
        'input[type="radio"]:checked:enabled',
      ) ??
      form?.querySelector<HTMLInputElement>('input[type="radio"]:enabled');
    control?.focus();
  }

  function allows(targetType: DraftType): boolean {
    return (
      sourceId === undefined ||
      (!!source &&
        compatibleLinkedSource({
          sourceType: source.conversationType,
          targetType,
        }))
    );
  }
  const target = $derived(selected && allows(selected) ? selected : undefined);
  const busy = $derived(submitting || loadingSources);

  function changeSource(id: string | undefined): void {
    sourceId = id;
    if (selected && !allows(selected)) selected = undefined;
    failed = false;
  }

  function selectType(value: DraftType): void {
    selected = value;
  }

  async function create(source?: LinkedDraftSource) {
    if (!target || busy) return false;
    failed = false;
    submitting = true;
    try {
      const saved = await submit(target, source);
      if (saved) open = false;
      else if (saved === false) failed = true;
      return saved;
    } finally {
      submitting = false;
    }
  }

  function cancelChoosing() {
    choosing = undefined;
    const button = target ? createButton : sourceTrigger;
    button?.focus({ preventScroll: true });
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !target) return;
    if (!sourceId) {
      void create();
    } else if (!source) {
      return;
    } else if (source.status === "draft") {
      void create({ kind: "draft", draftSlugId: source.slugId });
    } else if (target === "gathering") {
      void create({
        kind: "published",
        selection: {
          sourceType: "gathering",
          sourceConversationSlugId: source.slugId,
          closeSourceOnPublish: false,
        },
      });
    } else {
      choosing = { sourceId, targetType: target };
    }
  }
</script>

{#snippet sourceLabel(item: SourceItem, decorativeIcon = false)}
  <span class="flex min-w-0 items-center gap-2">
    {#if item.conversationType}
      <span class="flex shrink-0" aria-hidden={decorativeIcon}>
        <ConversationBadge kind={item.conversationType} variant="icon" />
      </span>
    {/if}
    <bdi class="min-w-0 wrap-anywhere">{item.label}</bdi>
  </span>
{/snippet}

<EditorDialog
  dirty={selected !== initialType || sourceId !== initialSourceId}
  busy={submitting}
  title={m.project_detail_new_conversation()}
  description={m.project_workspace_activity_picker_description()}
  closeLabel={m.project_workspace_activity_close()}
  dir={direction}
  footerInset="action"
  wide
  contentProps={{
    class: "max-w-[972px] [&_[data-dialog-description]]:sr-only",
  }}
  bind:open
>
  <form
    class="mt-6 border-t border-sky-lighter pt-6"
    {id}
    onsubmit={handleSubmit}
    aria-busy={submitting}
  >
    {#if retrySources}
      <div id={`${id}-retry`} class="mb-6">
        <ReadRetry
          message={m.linked_conversation_project_unavailable()}
          {...retrySources}
        />
      </div>
    {:else if loadingSources}
      <div class="mb-6">
        <LoadingStatus label={m.selector_loading()} />
      </div>
    {/if}
    {#if items.length > 0 && !loadingSources}
      <div
        class="
          mb-6 grid items-center gap-3 rounded-xl border border-sky-lighter
          bg-sky-off-white p-4
          md:grid-cols-[minmax(0,1fr)_minmax(14rem,40%)] md:p-6
        "
      >
        <div>
          <p
            id={`${id}-source`}
            class="flex items-center gap-2 font-semibold text-ink-dark"
          >
            <span
              class="icon-[lucide--link-2] size-4 text-primary-base"
              aria-hidden="true"
            ></span>
            {m.linked_conversation_project_label()}
          </p>
          <p id={`${id}-source-hint`} class="mt-1 text-sm text-ink-base"
            >{m.linked_conversation_project_picker_hint()}</p
          >
        </div>
        <Select
          type="single"
          variant="field"
          bind:triggerRef={sourceTrigger}
          dir={direction}
          {items}
          triggerLabel={sourceLabel}
          value={sourceId}
          onValueChange={changeSource}
          placeholder={m.linked_conversation_project_none()}
          clearable
          disabled={submitting}
          triggerProps={{
            "aria-labelledby": `${id}-source`,
            "aria-describedby": `${id}-source-hint`,
          }}
          triggerClass="min-h-11 bg-sky-white"
        >
          {#snippet itemLabel(item: SourceItem)}
            {@render sourceLabel(item, true)}
          {/snippet}
        </Select>
      </div>
    {/if}
    <fieldset
      class="disabled:[--choice-card-disabled-cursor:wait]"
      disabled={submitting}
    >
      <legend class="mb-2 text-base"
        >{m.project_workspace_activity_type()}</legend
      >
      <div
        class="
          grid grid-cols-3 gap-3.5
          max-md:grid-cols-1
        "
      >
        {#each draftTypes as type (type)}
          <SelectionCard
            mode="radio"
            name="conversationType"
            value={type}
            checked={target === type}
            disabled={!allows(type)}
            onselect={selectType}
          >
            {#snippet illustration()}
              <ConversationIllustration kind={type} />
            {/snippet}
            {#snippet heading()}
              <ConversationBadge kind={type} />
            {/snippet}
            {allows(type)
              ? conversationKinds[type].shortDescription()
              : m.linked_conversation_project_incompatible()}
          </SelectionCard>
        {/each}
      </div>
    </fieldset>
    {#if failed}
      <p class="mt-3 text-red-darkest" role="alert">
        {m.project_workspace_activity_create_error()}
      </p>
    {/if}
  </form>
  {#if choosingSource && choosing}
    {@render picker(
      choosingSource,
      choosing.targetType,
      (selection) => create({ kind: "published", selection }),
      cancelChoosing,
    )}
  {/if}
  {#snippet footer()}
    <Button
      bind:ref={createButton}
      type="submit"
      form={id}
      variant="solid"
      size="control"
      loading={submitting && !choosing}
      disabled={!target || busy}
    >
      {submitting && !choosing
        ? m.project_workspace_activity_creating()
        : m.project_workspace_activity_create()}
    </Button>
  {/snippet}
</EditorDialog>
