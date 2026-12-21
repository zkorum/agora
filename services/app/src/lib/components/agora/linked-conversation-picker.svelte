<script lang="ts">
  import { type Snippet, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import type { LinkedMappingAnalysis } from "#lib/api/linked-draft.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    compatibleLinkedSource,
    generatePendingMappingStatements,
    initialSelectionWithoutChoices,
    type LinkedConversation,
    type LinkedConversationSource,
    type LinkedConversationType,
    type LinkedSourceSelection,
    pendingMappingResponseIds,
    retainedMappingResponseIds,
    selectedLinkedContributions,
    selectLinkedConversation,
  } from "$logic/agora/linked-conversation.js";
  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import LinkedConversationCredit from "$ui/agora/linked-conversation-credit.svelte";
  import type { LinkedConversationCreditView } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import type { SelectItem } from "$ui/shared/view-types.js";

  import {
    type DetectedSourceLanguageCode,
    ZodSupportedSpokenLanguageCodes,
  } from "../../../../../shared/src/languages.js";
  import EditorDialog from "./editor-dialog.svelte";
  import LinkedContributionList from "./linked-contribution-list.svelte";
  import LinkedMappingStatements from "./linked-mapping-statements.svelte";
  import type { LinkedContributionPager } from "./view-types.js";

  let {
    sources,
    targetType,
    link,
    mode,
    pending = false,
    live,
  }: {
    sources: readonly LinkedConversationSource[];
    targetType: LinkedConversationType;
    link: LinkedConversation | undefined;
    mode:
      | {
          kind: "draft";
          onchange: (link: LinkedConversation | undefined) => boolean;
        }
      | {
          kind: "follow-up";
          sourceId: string;
          onconfirm:
            | ((
                selection: LinkedSourceSelection,
              ) => boolean | Promise<boolean | undefined>)
            | undefined;
          oncancel: () => void;
        }
      | {
          kind: "published";
          targetTitle: string;
          credit: LinkedConversationCreditView;
        };
    pending?: boolean;
    live?: LinkedContributionPager & {
      placeholder?: { content: Snippet; description?: string };
      analysis: LinkedMappingAnalysis | undefined;
      unloadedResponseIds?: ReadonlySet<string>;
      generationCheck?: Snippet;
      cancelVerification?: () => void;
      requireChange?: boolean;
      retryRefresh?: () => void;
    };
  } = $props();
  const dir = $derived(getTextDirection());
  const published = $derived(mode.kind === "published");
  const uid = $props.id();
  let chooser = $state<HTMLButtonElement | HTMLAnchorElement | null>(null);
  let sourceInput = $state<HTMLInputElement | null>(null);
  const source = $derived(
    link ? sources.find((item) => item.id === link.sourceId) : undefined,
  );
  const sourceTitle = $derived(
    source
      ? source.title || m.project_workspace_activity_untitled()
      : link
        ? m.linked_conversation_project_unavailable()
        : undefined,
  );
  const selected = $derived(
    source && link
      ? selectedLinkedContributions({ source, link, targetType })
      : [],
  );
  const compatible = $derived(
    sources.filter(
      (item) =>
        (mode.kind !== "follow-up" || item.id === mode.sourceId) &&
        compatibleLinkedSource({
          sourceType: item.conversationType,
          targetType,
        }),
    ),
  );
  const choices = $derived(
    compatible.map((item) => ({
      value: item.id,
      label: item.title || m.project_workspace_activity_untitled(),
      source: item,
    })),
  );
  const help = $derived(
    targetType === "gathering"
      ? m.linked_picker_amend_help()
      : targetType === "polis"
        ? m.linked_picker_mapping_help()
        : m.linked_picker_prioritizing_help(),
  );
  const sourceHint = $derived.by(() => {
    if (targetType === "polis" && source) {
      if (source.status === "draft") return m.linked_mapping_draft_hint();
      if (!source.contributions.length) return m.linked_picker_empty();
    }
    return choices.length || link ? help : m.linked_picker_no_sources();
  });
  const responseAction = $derived(
    targetType === "polis" &&
      source &&
      source.status !== "draft" &&
      source.contributions.length > 0
      ? m.linked_mapping_choose_responses()
      : undefined,
  );
  const placeholder = $derived(live?.placeholder);
  let picking = $state(untrack(() => mode.kind === "follow-up"));
  let sourceId = $state<string>();
  let scope = $state<LinkedConversation["selection"]>("specific");
  let outputLanguageCode = $state<DetectedSourceLanguageCode>();
  let ids = $state.raw<string[]>([]);
  let shownMappingIds = $state.raw<ReadonlySet<string>>();
  const statementToggles = new SvelteSet<string>();
  let opening = $state.raw<{
    link: LinkedConversation | undefined;
    sourceId: string | undefined;
    scope: LinkedConversation["selection"];
    ids: ReadonlySet<string>;
  }>();
  const dirty = $derived.by(() => {
    if (!opening) return false;
    if (sourceId !== opening.sourceId) return true;
    if (
      targetType === "polis" &&
      outputLanguageCode !== opening.link?.mappingOutputLanguageCode
    )
      return true;
    if (prioritizingResponses) return statementToggles.size > 0;
    const savedIds = opening.ids;
    return (
      scope !== opening.scope ||
      (scope === "specific" &&
        (ids.length !== savedIds.size || ids.some((id) => !savedIds.has(id))))
    );
  });
  let failure = $state<"apply" | "unlink" | "remove" | "generate">();
  const pendingResponseIds = $derived(
    !published && targetType === "polis" && source && link
      ? pendingMappingResponseIds({ source, link })
      : [],
  );
  // Local draft writes replace the link object. An equivalent refresh is safe.
  const conflict = $derived(
    picking &&
      opening !== undefined &&
      opening.link !== link &&
      JSON.stringify(opening.link) !== JSON.stringify(link),
  );
  const chosenSource = $derived(
    compatible.find((item) => item.id === sourceId),
  );
  // Keep the response choices stable while the dialog is open, but never
  // regenerate from stale wording or from a response that has disappeared.
  const draftSource = $derived.by(() => {
    const shown = shownMappingIds;
    if (live || !chosenSource || !shown) return chosenSource;
    return {
      ...chosenSource,
      contributions: chosenSource.contributions.filter((row) =>
        shown.has(row.id),
      ),
    };
  });
  const planningMapping = $derived(
    targetType === "polis" && draftSource?.status === "draft",
  );
  const prioritizingResponses = $derived(
    targetType === "prioritizing" &&
      draftSource?.conversationType === "gathering",
  );
  const recommendedIds = $derived(
    live?.analysis?.outcomes.approved.qualified.map((row) => row.id) ?? [],
  );
  const defaultLanguage = "source-default";
  type LanguageOption = DetectedSourceLanguageCode | typeof defaultLanguage;
  const languageItems = $derived.by((): SelectItem<LanguageOption>[] => {
    const locale = getLocale();
    const names = new Intl.DisplayNames([locale], { type: "language" });
    const code = draftSource?.sourceLanguageCode;
    return [
      {
        value: defaultLanguage,
        label: code
          ? m.linked_mapping_language_default({
              language: names.of(code) ?? code,
            })
          : m.linked_mapping_output_auto(),
      },
      ...ZodSupportedSpokenLanguageCodes.options
        .map((value) => ({
          value,
          label: names.of(value) ?? value,
          searchText: value,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, locale)),
    ];
  });
  const availableIds = $derived(
    new Set(
      planningMapping ? [] : draftSource?.contributions.map((row) => row.id),
    ),
  );
  const previous = $derived(link?.sourceId === sourceId ? link : undefined);
  const statementBaseline = $derived(
    previous ? new Set(selected.map((row) => row.id)) : availableIds,
  );
  const checkedIds = $derived.by(() => {
    // Keep previously selected, not-yet-loaded responses in the count and
    // let Clear remove them too. Saving must reflect the displayed selection.
    if (!prioritizingResponses)
      return scope === "specific"
        ? new Set(
            ids.filter(
              (id) =>
                availableIds.has(id) || live?.unloadedResponseIds?.has(id),
            ),
          )
        : availableIds;
    if (!statementToggles.size) return statementBaseline;
    return new Set([
      ...[...statementBaseline].filter((id) => !statementToggles.has(id)),
      ...[...statementToggles].filter(
        (id) => availableIds.has(id) && !statementBaseline.has(id),
      ),
    ]);
  });
  const count = $derived(checkedIds.size);
  const sourceNote = $derived.by(() => {
    if (published || !source || !link) return undefined;
    if (targetType === "polis") return undefined;
    if (targetType === "prioritizing") {
      if (source.status === "draft")
        return m.linked_picker_prioritizing_draft();
      if (source.status === "open") return m.linked_picker_prioritizing_live();
      return undefined;
    }
    return m.linked_open_copy_count({ count: formatAmount(selected.length) });
  });
  function choose(id: string | undefined) {
    if (pending) return;
    sourceId = id;
    failure = undefined;
    if (targetType === "prioritizing") {
      statementToggles.clear();
      scope = "specific";
      ids = previous ? selected.map((row) => row.id) : recommendedIds;
      return;
    }
    if (targetType === "polis") {
      const saved = link?.sourceId === id ? link : undefined;
      const shown = new Set(
        chosenSource?.status === "draft"
          ? []
          : chosenSource?.contributions.map((row) => row.id),
      );
      shownMappingIds = shown;
      outputLanguageCode = saved?.mappingOutputLanguageCode;
      scope = "specific";
      ids =
        saved && saved.mappingInputMode !== "planned"
          ? retainedMappingResponseIds(saved).filter(
              (id) => live !== undefined || shown.has(id),
            )
          : [...shown];
      return;
    }
    scope = link && id === link.sourceId ? link.selection : "all";
    ids = scope === "specific" ? selected.map((row) => row.id) : [];
  }
  function show() {
    if (pending || published) return;
    choose(mode.kind === "follow-up" ? mode.sourceId : link?.sourceId);
    opening = {
      link,
      sourceId,
      scope,
      ids: new Set(scope === "specific" ? ids : []),
    };
    picking = true;
  }
  function chooseFromList(id: string | undefined) {
    if (id === sourceId || pending || conflict) return;
    choose(id);
    // Replacing an existing link can discard edits; keep its explicit Apply.
    if (mode.kind !== "draft" || link || !chosenSource) return;
    if (initialSelectionWithoutChoices({ source: chosenSource, targetType })) {
      const value = selectLinkedConversation({
        source: chosenSource,
        targetType,
      });
      if (commit({ value, action: "apply" })) picking = false;
    }
  }
  // Snapshot the first usable page once; paging or refreshing must not reset edits.
  function initializeSelection() {
    if (picking && !opening && !placeholder && !pending) untrack(show);
  }
  $effect.pre(initializeSelection);
  async function restart() {
    show();
    await tick();
    sourceInput?.focus();
  }
  function commit({
    value,
    action,
  }: {
    value: LinkedConversation | undefined;
    action: "apply" | "unlink" | "remove" | "generate";
  }) {
    if (pending || mode.kind !== "draft" || conflict) return false;
    const saved = mode.onchange(value);
    failure = saved ? undefined : action;
    return saved;
  }
  function saveSelection() {
    if (pending || published || conflict || !draftSource) return false;
    let selection = scope;
    let retained = previous;
    if (prioritizingResponses) {
      const changes = [...statementToggles].filter((id) =>
        availableIds.has(id),
      );
      if (previous && !changes.length && !live) return true;
      // Restoring exclusions doesn't pin a live source. Choosing a subset does.
      selection =
        previous?.selection === "specific" ||
        changes.some((id) => statementBaseline.has(id))
          ? "specific"
          : "all";
      if (previous)
        retained = {
          ...previous,
          reviews: previous.reviews.filter(
            (row) =>
              row.accepted ||
              !statementToggles.has(row.id) ||
              !availableIds.has(row.id),
          ),
        };
    }
    const selectedIds =
      live || selection === "specific" ? [...checkedIds] : undefined;
    if (mode.kind === "follow-up") {
      if (!mode.onconfirm) return false;
      return mode.onconfirm({
        sourceId: draftSource.id,
        selectedIds,
        ...(targetType === "polis" &&
          !live && {
            seenResponseIds: [...(shownMappingIds ?? [])],
            mappingOutputLanguageCode: outputLanguageCode,
          }),
      });
    }
    let value: LinkedConversation;
    try {
      value = selectLinkedConversation({
        source: draftSource,
        targetType,
        selection,
        ...(targetType === "polis" && outputLanguageCode
          ? { mappingOutputLanguageCode: outputLanguageCode }
          : {}),
        selectedIds,
        previous: retained,
      });
    } catch {
      failure = "apply";
      return false;
    }
    return commit({ value, action: "apply" });
  }
  let applying = $state(false);
  async function apply() {
    if (applying || pending) return;
    applying = true;
    failure = undefined;
    try {
      const saved = await saveSelection();
      if (saved === undefined) return;
      if (saved) {
        picking = false;
        return;
      }
    } catch {
      // Keep the choices available to retry a failed follow-up creation.
    } finally {
      applying = false;
    }
    failure = "apply";
  }
  function generateMore() {
    if (
      pending ||
      picking ||
      published ||
      !source ||
      !link ||
      !pendingResponseIds.length
    )
      return;
    try {
      if (
        commit({
          value: generatePendingMappingStatements({ source, link }),
          action: "generate",
        })
      )
        chooser?.focus({ preventScroll: true });
    } catch {
      failure = "generate";
    }
  }
  function removeAmendmentResponse(id: string) {
    if (!source || !link || targetType !== "gathering") return false;
    return commit({
      value: selectLinkedConversation({
        source,
        targetType,
        selection: "specific",
        selectedIds: selected
          .filter((row) => row.id !== id)
          .map((row) => row.id),
        previous: link,
      }),
      action: "remove",
    });
  }
  function toggle(id: string) {
    if (pending || conflict) return;
    failure = undefined;
    if (prioritizingResponses) {
      if (!statementToggles.delete(id)) statementToggles.add(id);
      return;
    }
    if (scope === "all") {
      scope = "specific";
      ids = [...availableIds].filter((item) => item !== id);
      return;
    }
    ids = ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
  }
</script>

{#snippet sourceIcon(activity: LinkedConversationSource)}
  <ConversationBadge
    kind={activity.conversationType}
    method={activity.prioritizationMethod}
    variant="icon"
  />
{/snippet}

{#if mode.kind !== "follow-up"}
  <Panel
    appearance="activity"
    title={targetType === "gathering"
      ? m.gather_amend_responses_count({
          count: formatAmount(selected.length),
        })
      : undefined}
    labelledby={targetType === "gathering" ? undefined : `${uid}-source-label`}
    description={targetType === "gathering"
      ? link?.selection === "all" && !published
        ? m.linked_picker_all_help()
        : m.gather_amend_help()
      : undefined}
  >
    <div class="grid min-w-0 gap-4">
      {#if (failure === "remove" || failure === "generate") && !picking}<p
          role="alert">{m.authoring_action_failed()}</p
        >{/if}
      <div
        class="
          @container rounded-xl border border-sky-lighter bg-sky-lightest p-4
          md:p-6
        "
      >
        <div
          class="
            grid items-center gap-3
            @xl:grid-cols-8
          "
        >
          <div
            class="
              min-w-0
              @xl:col-span-5
            "
          >
            <svelte:element
              this={targetType === "gathering" ? "h3" : "h2"}
              id={`${uid}-source-label`}
              class="flex items-center gap-2 font-semibold text-ink-dark"
            >
              <span
                class="icon-[lucide--link-2] size-5 shrink-0 text-primary-base"
                aria-hidden="true"
              ></span>
              {m.linked_picker_title()}
            </svelte:element>
            {#if !published}
              <p
                id={`${uid}-source-hint`}
                class="mt-1 text-base/6 text-ink-base">{sourceHint}</p
              >
            {/if}
          </div>
          <div
            class="
              min-w-0
              @xl:col-span-3
            "
          >
            {#if mode.kind === "published"}
              <LinkedConversationCredit
                credit={mode.credit}
                targetTitle={mode.targetTitle}
                {dir}
              />
            {:else}
              <Button
                bind:ref={chooser}
                variant="neutral"
                size="control"
                disabled={pending || (!choices.length && !link)}
                aria-haspopup="dialog"
                class="
                  min-h-12 w-full min-w-0 justify-start gap-3 rounded-xl
                  text-start
                "
                aria-label={sourceTitle
                  ? `${responseAction ?? m.linked_picker_change()}: ${sourceTitle}`
                  : m.linked_picker_choose()}
                aria-describedby={sourceNote
                  ? `${uid}-source-hint ${uid}-source-note`
                  : `${uid}-source-hint`}
                onclick={show}
              >
                {#if source}
                  {@render sourceIcon(source)}
                {/if}
                <span class="min-w-0 flex-1 wrap-anywhere whitespace-normal">
                  <bdi>{sourceTitle ?? m.linked_picker_choose()}</bdi>
                  {#if responseAction}<span
                      class="block text-sm text-primary-base"
                      >{responseAction}</span
                    >{/if}
                </span>
                {#if targetType === "polis" && source?.status === "draft"}
                  <ConversationBadge status="draft" />
                {/if}
                <span
                  aria-hidden="true"
                  class="
                    icon-[lucide--chevron-down] size-4 shrink-0 text-sky-dark
                  "
                ></span>
              </Button>
            {/if}
          </div>
        </div>
        {#if pendingResponseIds.length}
          <div
            class="
              mt-4 flex flex-wrap items-center justify-between gap-2 border-t
              border-sky-lighter pt-3
            "
          >
            <p role="status" class="font-medium text-ink-dark">
              {m.linked_mapping_new_responses({
                count: formatAmount(pendingResponseIds.length),
              })}
            </p>
            <Button
              variant="neutral"
              size="control"
              disabled={pending}
              onclick={generateMore}>{m.linked_mapping_generate()}</Button
            >
          </div>
        {/if}
      </div>
      {#if sourceNote}
        <p id={`${uid}-source-note`} class="text-sm text-ink-light"
          >{sourceNote}</p
        >
      {/if}
      {#if targetType === "gathering" && source && link}{#key source.id}
          <LinkedContributionList
            {source}
            contributions={selected}
            amendment={{
              onremove: published ? undefined : removeAmendmentResponse,
              disabled: pending,
              focusChooser: () => chooser?.focus({ preventScroll: true }),
            }}
          />
        {/key}{/if}
    </div>
  </Panel>
{/if}

{#if !published}
  <EditorDialog
    internal
    dirty={!placeholder && dirty}
    busy={pending || applying}
    saveOnExit={mode.kind === "follow-up" || targetType === "polis"
      ? undefined
      : {
          save: saveSelection,
          disabled: conflict || !draftSource,
        }}
    bind:open={picking}
    {dir}
    title={m.linked_picker_choose()}
    description={placeholder ? placeholder.description : help}
    closeLabel={m.workspace_dialog_close()}
    children={placeholder?.content ?? controls}
    footer={placeholder ? undefined : footer}
    contentProps={{
      inert: !picking,
      onCloseAutoFocus: (event: Event) => {
        if (mode.kind === "follow-up" && !picking) {
          event.preventDefault();
          mode.oncancel();
        } else if (chooser?.isConnected) {
          event.preventDefault();
          chooser.focus({ preventScroll: true });
        }
      },
    }}
  />
  {#snippet controls()}
    <fieldset
      disabled={pending || applying || conflict}
      class="grid min-w-0 gap-4"
    >
      <Combobox
        type="single"
        items={choices}
        bind:inputRef={sourceInput}
        {dir}
        disabled={pending || conflict || mode.kind === "follow-up"}
        label={m.linked_picker_title()}
        placeholder={m.linked_picker_choose()}
        bind:value={() => sourceId, chooseFromList}
      >
        {#snippet leading(item: (typeof choices)[number] | undefined)}
          {#if item}{@render sourceIcon(item.source)}{/if}
        {/snippet}
        {#snippet itemLabel(item: (typeof choices)[number])}
          <span class="flex flex-wrap items-center gap-2">
            {@render sourceIcon(item.source)}
            <bdi class="min-w-0 wrap-anywhere">{item.label}</bdi>
            <ConversationBadge status={item.source.status} />
          </span>
        {/snippet}
      </Combobox>
      {#if link && mode.kind === "draft"}
        <Button
          variant="quiet"
          class="justify-self-start"
          disabled={pending}
          onclick={() => {
            if (commit({ value: undefined, action: "unlink" })) picking = false;
          }}>{m.linked_picker_unlink()}</Button
        >
      {/if}
      {#if draftSource}
        {#if targetType === "gathering"}
          <SegmentedControl
            label={m.linked_picker_scope()}
            items={[
              { value: "all", label: m.linked_picker_all() },
              { value: "specific", label: m.linked_picker_specific() },
            ]}
            value={scope}
            onchange={(value: string) => {
              if (value === "specific" && scope === "all")
                ids = [...availableIds];
              if (value === "all" || value === "specific") scope = value;
            }}
          />
          {#if scope === "all"}<p>{m.linked_picker_all_help()}</p>{/if}
        {/if}
        {#if targetType === "polis"}
          {#if !live && !planningMapping && draftSource.contributions.length}
            <Combobox
              type="single"
              items={languageItems}
              {dir}
              disabled={pending || conflict}
              label={m.linked_mapping_language()}
              placeholder={m.selector_search()}
              bind:value={
                () => outputLanguageCode ?? defaultLanguage,
                (value: LanguageOption | undefined) => {
                  outputLanguageCode =
                    value === defaultLanguage ? undefined : value;
                  failure = undefined;
                }
              }
            />
          {/if}
          {#if link?.reviews.length && !previous}
            <p>{m.linked_mapping_source_change()}</p>
          {/if}
          <div class="grid gap-1">
            <h3 class="font-semibold text-ink-dark"
              >{m.authoring_responses()}</h3
            >
            {#if !live && draftSource.status === "open" && draftSource.allowNewResponses}
              <p class="text-sm text-ink-light"
                >{m.linked_mapping_ongoing_help()}</p
              >
            {/if}
          </div>
        {/if}
        {#if !planningMapping}
          {#if targetType !== "polis" || draftSource.contributions.length}
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p
                aria-live="polite"
                class="
                  rounded-full bg-primary-lightest px-2.5 py-1 text-sm
                  font-semibold text-primary-dark
                "
                >{m.selector_selected_count({
                  count: formatExactAmount(count),
                })}</p
              >
              {#if draftSource.conversationType === "polis"}
                {#if count || recommendedIds.length}
                  <Button
                    variant="quiet"
                    size="control"
                    class="min-h-11 text-sm"
                    onclick={() => {
                      ids = count ? [] : recommendedIds;
                      failure = undefined;
                    }}
                    >{count
                      ? m.linked_picker_deselect_all()
                      : m.linked_picker_select_recommended()}</Button
                  >
                {/if}
              {:else if targetType === "polis"}
                <div class="flex flex-wrap items-center gap-1">
                  <Button
                    variant="quiet"
                    size="control"
                    disabled={pending ||
                      conflict ||
                      [...availableIds].every((id) => checkedIds.has(id))}
                    onclick={() => {
                      ids = [...new Set([...checkedIds, ...availableIds])];
                      failure = undefined;
                    }}>{m.linked_mapping_select_all()}</Button
                  >
                  <Button
                    variant="quiet"
                    size="control"
                    disabled={pending || conflict || count === 0}
                    onclick={() => {
                      ids = [];
                      failure = undefined;
                    }}>{m.selector_clear()}</Button
                  >
                </div>
              {/if}
            </div>
          {/if}
          {#key draftSource.id}
            {#if draftSource.conversationType === "polis"}
              <LinkedMappingStatements
                source={draftSource}
                analysis={live?.analysis}
                selectedIds={checkedIds}
                ontoggle={toggle}
              />
            {:else}
              <!-- When new responses are selected by default, loading more must be deliberate. -->
              <LinkedContributionList
                source={draftSource}
                contributions={draftSource.contributions}
                selectedIds={checkedIds}
                ontoggle={toggle}
                pager={live}
                autoLoad={!pending &&
                  !conflict &&
                  !live?.retryRefresh &&
                  (prioritizingResponses ? !!previous : scope === "specific")}
              />
            {/if}
          {/key}
          {#if live?.retryRefresh}
            <p role="status">{m.authoring_action_failed()}</p>
            <Button
              variant="neutral"
              class="justify-self-start"
              loading={live.loading}
              onclick={live.retryRefresh}>{m.auth_retry()}</Button
            >
          {/if}
        {/if}
      {/if}
      {#if mode.kind === "follow-up" && !draftSource}<p role="alert">
          {m.linked_conversation_project_unavailable()}
        </p>
      {:else if conflict}<p role="alert">{m.linked_picker_conflict()}</p>
      {:else if failure}<p role="alert">{m.authoring_action_failed()}</p>{/if}
    </fieldset>
  {/snippet}
  {#snippet footer(requestClose: () => void)}
    <div class="
      flex w-full flex-col items-end
      [&>p]:mb-2.5
    ">
      {@render live?.generationCheck?.()}
      <div class="flex w-full flex-wrap justify-end gap-2.5">
        <Button
          variant="neutral"
          disabled={!live?.cancelVerification && (pending || applying)}
          onclick={live?.cancelVerification ?? requestClose}
          >{m.project_create_cancel()}</Button
        >
        {#if conflict}
          <Button variant="solid" disabled={pending} onclick={restart}
            >{m.linked_picker_change()}</Button
          >
        {:else}
          <Button
            variant="solid"
            class="h-auto min-h-10 max-w-full py-1"
            loading={applying}
            disabled={!applying &&
              (pending ||
                !draftSource ||
                (mode.kind === "follow-up" && !mode.onconfirm) ||
                (live?.requireChange && !dirty))}
            onclick={apply}
          >
            <span
              class={[
                "min-w-0 wrap-anywhere whitespace-normal",
                !applying && "px-3",
              ]}
            >
              {failure === "apply"
                ? m.auth_retry()
                : targetType === "polis" &&
                    !planningMapping &&
                    draftSource?.contributions.length
                  ? m.linked_mapping_generate()
                  : m.linked_picker_apply()}
            </span>
          </Button>
        {/if}
      </div>
    </div>
  {/snippet}
{/if}
