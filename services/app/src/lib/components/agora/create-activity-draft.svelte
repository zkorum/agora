<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick, untrack } from "svelte";

  import { defaultGatheringResponseFormat } from "#lib/api/agora/draft-authoring.js";
  import type { DraftType } from "#lib/api/agora/projects.js";
  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { createComparisonDraft } from "#lib/api/comparison-draft.js";
  import { refreshDraftOverview } from "#lib/api/draft-cache.js";
  import {
    createGatheringDraft,
    gatheringDraftQuery,
  } from "#lib/api/gathering-draft.js";
  import {
    createLinkedDraft,
    type LinkedDraftSource,
    linkedSourceCatalogOptions,
    type PublishedSelection,
  } from "#lib/api/linked-draft.js";
  import {
    createMappingDraft,
    mappingDraftQuery,
  } from "#lib/api/mapping-draft.js";
  import { prioritizingDraftQuery } from "#lib/api/prioritizing-draft.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import ConversationTypeHelp from "$components/shared/conversation-type-help.svelte";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    facilitatorLinkedNext,
    type LinkedCatalogSource,
    type LinkedConversationSource,
  } from "$logic/agora/linked-conversation.js";
  import { getPrioritizingDraftEdits } from "$state/agora/prioritizing-draft-edits.svelte.js";
  import LinkedConversationNext from "$ui/agora/linked-conversation-next.svelte";
  import type { LinkedConversationPickerOpening } from "$ui/agora/view-types.js";
  import WorkspaceCreateButton from "$ui/agora/workspace-create-button.svelte";
  import Button from "$ui/shared/button.svelte";
  import { getDialogHistory } from "$ui/shared/dialog-views.js";

  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { shortSlugIdSchema } from "../../../../../shared/src/types/zod-slug-id.js";
  import ConversationTypeCards from "./conversation-type-cards.svelte";
  import LinkedConversationFollowUps from "./linked-conversation-follow-ups.svelte";
  import LiveLinkedContributionPicker from "./live-linked-contribution-picker.svelte";
  import {
    managementConversationHref,
    managementDraftHref,
  } from "./management-navigation.js";
  import MappingGenerationCheck from "./mapping-generation-check.svelte";
  import { previousScreenState } from "./organization-navigation.js";
  import ProjectConversationPicker from "./project-conversation-picker.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import type { MappingGenerationVerifier } from "./view-types.js";

  let {
    projectSlugId,
    userId,
    sourceConversationSlugId,
    anchorId,
    catalog,
    context = "project",
    disabled = false,
    shortcuts = false,
    beforeCreate,
  }: {
    projectSlugId: string;
    userId: string;
    sourceConversationSlugId?: string;
    anchorId?: string;
    catalog?: readonly LinkedCatalogSource[];
    context?: "project" | "activity";
    disabled?: boolean;
    shortcuts?: boolean;
    beforeCreate?: (dismissPicker: () => void) => Promise<boolean>;
  } = $props();
  const session = getProjectManagementSession();
  const dialogHistory = getDialogHistory();
  let generationCheck = $state.raw<MappingGenerationVerifier>();
  const getPrioritizingScope = getPrioritizingDraftEdits();
  const cache = useQueryClient();
  let initialType = $state<DraftType>();
  let initialSourceId = $state<string>();
  let pickerOpener: HTMLElement | undefined;
  let dismissed = $state(false);
  const next = $derived(
    anchorId && catalog
      ? facilitatorLinkedNext({
          sources: catalog,
          anchorId,
          context,
        })
      : undefined,
  );
  interface Bookmark {
    type: DraftType;
    id: string;
  }
  // Keep the existing project and direct-amendment bookmarks. Setup can
  // offer a direct amendment and a different linked creation on the same page.
  const bookmarkSource = $derived(
    shortcuts
      ? "shortcuts"
      : context === "activity"
        ? `setup:${anchorId}`
        : (anchorId ?? sourceConversationSlugId),
  );
  const storageKey = $derived(
    `agora.pending-mapping-draft:${userId}:${projectSlugId}${bookmarkSource ? `:${bookmarkSource}` : ""}`,
  );
  function readBookmark(): Bookmark | undefined {
    try {
      const stored = sessionStorage.getItem(storageKey);
      if (!stored) return;
      const separator = stored.indexOf(":");
      const id = shortSlugIdSchema.safeParse(stored.slice(separator + 1)).data;
      if (!id) return;
      if (separator === -1) return { type: "polis", id };
      const type = stored.slice(0, separator);
      // Legacy QV bookmarks now resolve through the same Prioritizing read.
      if (type === "qv") return { type: "prioritizing", id };
      if (type === "gathering" || type === "prioritizing") return { type, id };
    } catch {
      /* Tab storage can be disabled. */
    }
  }
  let pending = $state(untrack(readBookmark));
  let pickerOpen = $state(false);
  let mappingSource = $state.raw<LinkedConversationSource>();
  const sourcesQuery = createQuery(() => ({
    ...linkedSourceCatalogOptions({
      onSessionError: session.reportSessionError,
      client: session.client,
      getUserId: () => session.userId,
      locale: getDisplayLocale(),
      projectSlugId,
    }),
    enabled: pickerOpen,
  }));
  const sources = $derived(
    (
      (!sourcesQuery.isError || isTransientReadFailure(sourcesQuery.error)
        ? (sourcesQuery.data ?? catalog)
        : undefined) ?? []
    ).filter((source) => source.conversationType !== "prioritizing"),
  );
  let createButton = $state.raw<HTMLButtonElement | null>(null);
  let operation = $state<DraftType | "checking">();
  const busy = $derived(operation !== undefined);
  const creating = $derived(operation === "checking" ? undefined : operation);
  const amendment = $derived(sourceConversationSlugId !== undefined);
  const recovery = $derived(pending !== undefined && !creating);
  let failed = $state(false);
  let generationLimited = $state(false);
  let missing = $state(false);
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  function remember(bookmark: Bookmark | undefined) {
    pending = bookmark;
    try {
      if (bookmark)
        sessionStorage.setItem(
          storageKey,
          bookmark.type === "polis"
            ? bookmark.id
            : `${bookmark.type}:${bookmark.id}`,
        );
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* Keep the bookmark in memory for this visit. */
    }
  }
  function active() {
    return mounted && session.userId === userId && !navigating.type;
  }
  async function restoreFocus() {
    await tick();
    if (active() && !busy && document.activeElement === document.body)
      createButton?.focus({ preventScroll: !recovery });
  }
  export function canOpenPicker() {
    return !busy && !pending && !disabled && !pickerOpen && !navigating.type;
  }
  export function openPicker({
    targetType,
    sourceId,
    opener,
  }: {
    targetType?: DraftType;
    sourceId?: string;
    opener?: HTMLElement;
  } = {}) {
    if (!canOpenPicker()) return;
    initialType = targetType;
    initialSourceId = sourceId;
    pickerOpener =
      opener ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined);
    pickerOpen = true;
  }
  function setPickerOpen(open: boolean) {
    pickerOpen = open;
    if (!open) {
      pickerOpener?.focus({ preventScroll: true });
      pickerOpener = undefined;
      void restoreFocus();
    }
  }
  async function enter(href: string) {
    if (!active()) return;
    const key = storageKey;
    pickerOpen = false;
    mappingSource = undefined;
    if (dialogHistory) {
      if (!(await dialogHistory.afterDismiss())) return;
    } else await tick();
    if (!active()) return;
    await goto(href, { state: previousScreenState(page.route.id) });
    if (mounted) pending = undefined;
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* Optional tab storage. */
    }
  }
  async function check({ id, type }: Bookmark) {
    const owner = getPrioritizingScope();
    const scope = {
      client: session.client,
      getUserId: () => session.userId,
      locale: getDisplayLocale(),
      draftSlugId: id,
      onSessionError: session.reportSessionError,
    };
    const result =
      type === "gathering"
        ? await cache.query(gatheringDraftQuery(scope))
        : type === "prioritizing"
          ? await cache.query(
              prioritizingDraftQuery({
                scope: {
                  ...scope,
                  onUnavailable: () => {
                    if (owner && getPrioritizingScope() === owner)
                      owner.edits.delete(id);
                  },
                },
              }),
            )
          : await cache.query(mappingDraftQuery(scope));
    if (!active()) return;
    if (result.kind !== "unavailable")
      refreshDraftOverview({ cache, userId, projectSlugId });
    if (result.kind === "draft" && result.draft.projectSlugId === projectSlugId)
      await enter(managementDraftHref(id));
    else if (result.kind === "published")
      await enter(managementConversationHref(result.conversationSlugId));
    else missing = true;
  }
  async function submit(type?: DraftType, source?: LinkedDraftSource) {
    const client = session.client;
    if (busy || !client || !active()) return;
    operation = pending ? "checking" : type;
    failed = false;
    generationLimited = false;
    missing = false;
    try {
      if (pending) {
        await check(pending);
        return;
      }
      if (!type) return;
      if (beforeCreate) {
        const visit = storageKey;
        const ready = await beforeCreate(() => {
          if (!active() || (!pickerOpen && !mappingSource)) return;
          mappingSource = undefined;
          setPickerOpen(false);
        });
        if (
          !ready ||
          !active() ||
          storageKey !== visit ||
          session.client !== client
        )
          return "cancelled";
      }
      const id = generateRandomSlugId();
      const bookmark = { id, type };
      remember(bookmark);
      const body = {
        projectSlugId,
        draftSlugId: id,
        conversationTitle: m.project_workspace_activity_untitled(),
      };
      try {
        if (source) {
          const visit = storageKey;
          const current = () => active() && storageKey === visit;
          const result = await createLinkedDraft({
            client,
            challenge: async () => {
              if (!current()) return;
              // The 428 rolled back creation. Reloading during the challenge
              // must not offer recovery for a draft that cannot exist.
              remember(undefined);
              const token = await generationCheck?.verify(current);
              if (!token || !current()) return;
              remember(bookmark);
              return token;
            },
            body: {
              ...body,
              method: type === "prioritizing" ? "comparisons" : type,
              source,
            },
          });
          if (result === "cancelled" || !current()) return "cancelled";
          refreshDraftOverview({ cache, userId, projectSlugId });
        } else if (type === "gathering") {
          await createGatheringDraft({
            client,
            cache,
            getUserId: () => session.userId,
            body:
              sourceConversationSlugId && !shortcuts
                ? { ...body, sourceConversationSlugId }
                : { ...body, responseFormat: defaultGatheringResponseFormat() },
          });
        } else if (type === "prioritizing") {
          await createComparisonDraft({
            client,
            cache,
            getUserId: () => session.userId,
            body,
          });
        } else {
          await createMappingDraft({
            client,
            cache,
            getUserId: () => session.userId,
            body,
          });
        }
      } catch (error) {
        if (!active()) return;
        session.reportSessionError(error);
        if (isUncertainWrite(error)) await check(bookmark);
        else {
          remember(undefined);
          if (source && type === "polis" && hasHttpStatus(error, 429)) {
            generationLimited = true;
            return "cancelled";
          }
          failed = true;
        }
        return;
      }
      await enter(managementDraftHref(id));
    } catch {
      if (active()) failed = true;
    } finally {
      if (mounted) operation = undefined;
    }
  }

  async function create(type: DraftType, source?: LinkedDraftSource) {
    const result = await submit(type, source);
    await restoreFocus();
    if (result === "cancelled") return;
    return !!pending || (!failed && !missing);
  }

  function start(input: LinkedConversationPickerOpening) {
    if (busy || pending || disabled || navigating.type) return;
    const source = catalog?.find((row) => row.id === input.option.sourceId);
    if (!source) return;
    const target = input.option.targetType;
    if (target === "prioritizing") {
      openPicker({ ...input.option, opener: input.opener });
    } else if (source.status === "draft") {
      void create(target, { kind: "draft", draftSlugId: source.slugId });
    } else if (target === "gathering") {
      void create("gathering", {
        kind: "published",
        selection: {
          sourceType: "gathering",
          sourceConversationSlugId: source.slugId,
          closeSourceOnPublish: false,
        },
      });
    } else {
      generationLimited = false;
      pickerOpener = input.opener;
      mappingSource = source;
    }
  }

  function dismiss(event: MouseEvent) {
    if (event.currentTarget instanceof HTMLElement) {
      const target =
        context === "activity"
          ? event.currentTarget
              .closest("section")
              ?.parentElement?.closest("section")
              ?.querySelector("h1")
          : event.currentTarget.closest("article")?.querySelector("h3 a");
      if (target instanceof HTMLElement) {
        if (target.matches("h1")) target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    }
    failed = false;
    dismissed = true;
  }
</script>

<svelte:window
  ononline={() => {
    if (pending) void submit();
  }}
/>
{#if shortcuts}
  <div
    class="
      rounded-xl border border-dashed border-sky-light p-[clamp(16px,2vw,32px)]
    "
    aria-busy={busy}
  >
    <div
      class="
        mb-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1
      "
    >
      <h3 class="text-sm text-ink-light"
        >{m.project_detail_new_conversation()}</h3
      >
      <ConversationTypeHelp />
    </div>
    <ConversationTypeCards
      mode="action"
      {creating}
      disabled={(type: DraftType) =>
        disabled || (creating !== type && (busy || !!pending))}
      onselect={(type: DraftType) => void create(type)}
    />
  </div>
{:else if next?.followUps.length}
  <LinkedConversationFollowUps followUps={next.followUps} />
{:else if next?.suggestions.length && !dismissed}
  <LinkedConversationNext
    suggestions={next.suggestions}
    headingLevel={context === "activity" ? 2 : 4}
    creating={pickerOpen || mappingSource ? undefined : creating}
    disabled={disabled || busy || !!pending}
    oncreate={start}
    ondismiss={dismiss}
  />
{/if}
{#if !anchorId && !shortcuts && !amendment && !recovery}
  <WorkspaceCreateButton
    bind:ref={createButton}
    label={m.project_detail_new_conversation()}
    mobile={{ label: m.project_detail_new_conversation_short(), docked: true }}
    icon="mobile-only"
    size="md"
    {disabled}
    loading={busy && !pickerOpen}
    onclick={() => {
      openPicker();
    }}
  />
{/if}
{#if amendment || recovery || failed}
  <div class="flex flex-wrap items-center gap-3">
    {#if !busy && (recovery || failed)}<p role="status"
        >{missing
          ? m.project_draft_not_found()
          : pending
            ? m.mapping_draft_unconfirmed()
            : m.authoring_action_failed()}</p
      >{/if}
    {#if amendment || recovery}<Button
        bind:ref={createButton}
        variant="solid"
        {disabled}
        loading={busy && !pickerOpen}
        onclick={async () => {
          if (recovery) {
            await submit();
            await restoreFocus();
          } else {
            await create("gathering");
          }
        }}
        >{recovery
          ? m.project_create_check_again()
          : m.linked_conversation_project_create_amendment()}</Button
      >
    {/if}
    {#if missing}<Button
        variant="quiet"
        onclick={() => {
          remember(undefined);
          missing = false;
          void restoreFocus();
        }}>{m.project_create_cancel()}</Button
      >{/if}
  </div>
{/if}
{#if pickerOpen}
  <ProjectConversationPicker
    bind:open={() => pickerOpen, setPickerOpen}
    direction={getTextDirection()}
    loadingSources={sourcesQuery.isPending && !catalog}
    {sources}
    {initialSourceId}
    {initialType}
    submit={create}
    {picker}
    retrySources={showReadRetry(sourcesQuery)
      ? {
          loading: sourcesQuery.isFetching,
          retry: () => void sourcesQuery.refetch(),
        }
      : undefined}
  />
{/if}
{#if mappingSource}
  {@render picker(
    mappingSource,
    "polis",
    (selection) => create("polis", { kind: "published", selection }),
    () => {
      mappingSource = undefined;
      pickerOpener?.focus({ preventScroll: true });
      pickerOpener = undefined;
    },
  )}
{/if}

{#snippet picker(
  source: LinkedConversationSource,
  targetType: "polis" | "prioritizing",
  onconfirm: (selection: PublishedSelection) => Promise<boolean | undefined>,
  oncancel: () => void,
)}
  <LiveLinkedContributionPicker
    {projectSlugId}
    {source}
    {targetType}
    {onconfirm}
    {oncancel}
    pending={busy}
    cancelVerification={generationCheck?.getCancel()}
  >
    {#if targetType === "polis" && generationLimited}
      <p class="w-full" role="alert"
        >{m.linked_mapping_generation_rate_limit()}</p
      >
    {/if}
    <MappingGenerationCheck bind:this={generationCheck} />
  </LiveLinkedContributionPicker>
{/snippet}
