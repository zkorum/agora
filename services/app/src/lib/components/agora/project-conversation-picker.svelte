<script lang="ts">
  import { untrack } from "svelte";

  import {
    type CreateProjectConversationDraftInput,
    type ProjectConversationType,
    projectConversationTypeSchema,
  } from "#lib/api/agora/projects.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    compatibleLinkedSource,
    initialSelectionWithoutChoices,
    type LinkedConversationSource,
    type LinkedConversationSuggestion,
    type LinkedSourceSelection,
  } from "$logic/agora/linked-conversation.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import { conversationKinds } from "$ui/agora/conversation-kinds.js";
  import Button from "$ui/shared/button.svelte";
  import Select from "$ui/shared/select.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import LinkedConversationPicker from "./linked-conversation-picker.svelte";

  let {
    open = $bindable(),
    direction,
    pending,
    sources,
    initialSourceId,
    oncreate,
  }: {
    open: boolean;
    direction: "ltr" | "rtl";
    pending: boolean;
    sources: readonly LinkedConversationSource[];
    initialSourceId?: string;
    oncreate: (
      input: Omit<CreateProjectConversationDraftInput, "projectSlug">,
    ) => Promise<boolean>;
  } = $props();

  const id = $props.id();
  let selected = $state<ProjectConversationType>();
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
  let choosing = $state.raw<LinkedConversationSuggestion>();
  let createButton = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  let sourceTrigger = $state.raw<HTMLButtonElement | null>(null);
  const busy = $derived(submitting || pending);

  function allows(targetType: ProjectConversationType): boolean {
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

  function changeSource(id: string | undefined): void {
    sourceId = id;
    if (selected && !allows(selected)) selected = undefined;
    failed = false;
  }

  function selectType(value: ProjectConversationType): void {
    selected = value;
  }

  async function create(
    sourceSelection?: LinkedSourceSelection,
  ): Promise<boolean> {
    if (
      !open ||
      busy ||
      target === undefined ||
      sourceId !== sourceSelection?.sourceId
    )
      return false;
    failed = false;
    submitting = true;
    try {
      const saved = await oncreate({
        conversationType: target,
        sourceSelection,
      });
      if (saved) open = false;
      else failed = true;
      return saved;
    } catch {
      failed = true;
      return false;
    } finally {
      submitting = false;
    }
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !target) return;
    if (!sourceId) {
      void create();
      return;
    }
    if (!source) return;
    const selection = initialSelectionWithoutChoices({
      source,
      targetType: target,
    });
    if (selection) void create(selection);
    else choosing = { sourceId, targetType: target };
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
  dirty={selected !== undefined || sourceId !== initialSourceId}
  {busy}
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
    onsubmit={submit}
    aria-busy={busy}
  >
    {#if items.length > 0}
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
          disabled={busy}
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
      disabled={busy}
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
        {#each projectConversationTypeSchema.options as type (type)}
          <SelectionCard
            mode="radio"
            name="conversationType"
            value={type}
            checked={target === type}
            disabled={!allows(type)}
            onselect={selectType}
          >
            {#snippet heading()}
              <ConversationBadge kind={type} />
            {/snippet}
            {allows(type)
              ? conversationKinds[type].description()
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
  {#if choosing}
    <LinkedConversationPicker
      {sources}
      targetType={choosing.targetType}
      link={undefined}
      pending={busy}
      mode={{
        kind: "follow-up",
        sourceId: choosing.sourceId,
        onconfirm: create,
        oncancel: () => {
          choosing = undefined;
          const button = target ? createButton : sourceTrigger;
          button?.focus({ preventScroll: true });
        },
      }}
    />
  {/if}
  {#snippet footer()}
    <Button
      bind:ref={createButton}
      type="submit"
      form={id}
      variant="solid"
      size="control"
      disabled={busy || target === undefined}
    >
      {#if busy}<Spinner />{/if}
      {busy
        ? m.project_workspace_activity_creating()
        : m.project_workspace_activity_create()}
    </Button>
  {/snippet}
</EditorDialog>
