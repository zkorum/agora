<script lang="ts">
  import { onDestroy } from "svelte";

  import type { ConversationOrderSaveResult } from "#lib/api/project-conversation-order.js";
  import * as m from "#lib/paraglide/messages.js";
  import { conversationOrderViolation } from "$logic/agora/project-conversation-order.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import EditorDialog from "./editor-dialog.svelte";
  import { attachConversationOrderDrag } from "./project-conversation-order-drag.js";
  import {
    type ConversationOrderSnapshot,
    type ConversationOrderSource,
    projectConversationOrderRows,
  } from "./project-conversation-order-presentation.js";
  import ProjectConversationOrderRow from "./project-conversation-order-row.svelte";

  let {
    dir,
    disabled,
    getCachedOrder,
    loadOrder,
    saveOrder,
  }: {
    dir: "ltr" | "rtl";
    disabled: boolean;
    getCachedOrder: () => ConversationOrderSnapshot | undefined;
    loadOrder: () => Promise<ConversationOrderSnapshot | undefined>;
    saveOrder: (input: {
      expectedRevision: number;
      ids: string[];
    }) => Promise<ConversationOrderSaveResult>;
  } = $props();
  let open = $state(false);
  // An opening read may finish after Cancel and a subsequent Reorder.
  let opening = 0;
  let operation = $state<"reading" | "saving">();
  let refreshFailed = $state(false);
  let review = $state<"conflict" | "uncertain">();
  let latest = $state.raw<ConversationOrderSnapshot>();
  let membershipChanged = $state(false);
  let error = $state("");
  let announcement = $state("");
  let original = $state.raw<ConversationOrderSnapshot>();
  let ids = $state.raw<string[]>([]);
  const base = $derived(latest ?? original);
  const sourceList = $derived(base?.sources ?? []);
  const sources = $derived(new Map(sourceList.map((row) => [row.id, row])));
  const rows = $derived(projectConversationOrderRows({ ids, sources }));
  const savedPositions = $derived(
    new Map(latest?.sources.map(({ id }, index) => [id, index + 1])),
  );
  const changed = $derived(
    base !== undefined && !sameOrder({ candidate: ids, snapshot: base }),
  );
  const needsRead = $derived(
    refreshFailed || !original || (review !== undefined && !latest),
  );
  const busy = $derived(operation !== undefined);
  const closeBlocked = $derived(
    operation === "saving" || (operation === "reading" && review !== undefined),
  );
  const moveBlocked = $derived(
    !original || closeBlocked || (review !== undefined && needsRead),
  );
  const violation = $derived(
    constraintError({ candidate: ids, rows: sourceList }),
  );
  const saveBlocked = $derived(busy || needsRead || disabled || !!violation);
  let draggedId = $state<string>();
  let targetId = $state<string>();
  const dropBounds = $derived.by(() => {
    const id = draggedId;
    if (id === undefined) return undefined;
    if (violation) return { first: 0, end: ids.length };
    // Moving one row in a valid order can cross only its own source or children.
    const parent = sources.get(id)?.linkedConversation?.sourceId;
    const firstChild = ids.findIndex(
      (child) => sources.get(child)?.linkedConversation?.sourceId === id,
    );
    return {
      first: parent === undefined ? 0 : ids.indexOf(parent) + 1,
      end: firstChild === -1 ? ids.length : firstChild,
    };
  });
  let alive = true;
  onDestroy(() => {
    alive = false;
  });

  function sameOrder({
    candidate,
    snapshot,
  }: {
    candidate: string[];
    snapshot: ConversationOrderSnapshot;
  }) {
    return (
      candidate.length === snapshot.sources.length &&
      candidate.every((id, index) => id === snapshot.sources[index].id)
    );
  }

  function setOrder(snapshot: ConversationOrderSnapshot | undefined) {
    original = snapshot;
    ids = snapshot?.sources.map(({ id }) => id) ?? [];
    latest = undefined;
    review = undefined;
    membershipChanged = false;
    refreshFailed = false;
    error = "";
    announcement = "";
  }

  async function start(event: MouseEvent) {
    if (open || disabled) return;
    if (event.currentTarget instanceof HTMLButtonElement)
      event.currentTarget.focus({ preventScroll: true });
    opening++;
    operation = undefined;
    setOrder(getCachedOrder());
    open = true;
    await refresh();
  }

  function constraintError({
    candidate,
    rows,
  }: {
    candidate: string[];
    rows: readonly ConversationOrderSource[];
  }) {
    const violation = conversationOrderViolation({
      ids: candidate,
      sources: rows,
    });
    if (!violation) return undefined;
    const title = (id: string) =>
      rows.find((row) => row.id === id)?.title ??
      m.project_workspace_activity_untitled();
    return m.project_order_constraint({
      source: title(violation.sourceId),
      followUp: title(violation.id),
    });
  }

  function move({ id, index }: { id: string; index: number }): boolean {
    if (
      moveBlocked ||
      !ids.includes(id) ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= ids.length
    )
      return false;
    if (ids[index] === id) {
      error = "";
      return true;
    }
    const next = ids.filter((value) => value !== id);
    next.splice(index, 0, id);
    const nextViolation = constraintError({
      candidate: next,
      rows: sourceList,
    });
    error = "";
    if (nextViolation && !violation) {
      error = nextViolation;
      announcement = "";
      return false;
    }
    ids = next;
    announcement = m.project_order_moved({
      title: sources.get(id)?.title ?? m.project_workspace_activity_untitled(),
      position: formatExactAmount(index + 1),
    });
    return true;
  }

  function attachDrag(list: HTMLOListElement) {
    return attachConversationOrderDrag({
      list,
      enabled: () => !moveBlocked,
      highlight: (drag) => {
        draggedId = drag?.draggedId;
        targetId = drag?.targetId;
      },
      drop: ({ id, targetId }) => move({ id, index: ids.indexOf(targetId) }),
    });
  }

  async function save() {
    if (saveBlocked || !base) return false;
    if (!review && sameOrder({ candidate: ids, snapshot: base })) return true;
    operation = "saving";
    error = "";
    try {
      const result = await saveOrder({
        ids,
        expectedRevision: base.revision,
      });
      if (!alive) return false;
      if (result === "saved") {
        showSuccessToast({
          id: "project-conversation-order",
          message: m.project_order_saved(),
        });
        return true;
      } else if (result === "unavailable") {
        setOrder(undefined);
        open = false;
      } else if (
        result === "conflict" ||
        result === "uncertain" ||
        result === "invalid"
      ) {
        review = result === "uncertain" ? "uncertain" : "conflict";
        // Retain every reviewed row if the next reconciliation read fails.
        original = base;
        latest = undefined;
        operation = "reading";
        return await readLatest();
      } else {
        error = m.project_order_save_failed();
      }
    } catch {
      error = review
        ? m.project_order_reload_failed()
        : m.project_order_save_failed();
    } finally {
      operation = undefined;
    }
    return false;
  }

  async function readLatest() {
    const requestOpening = opening;
    const snapshot = await loadOrder();
    if (!alive || !open || opening !== requestOpening) return false;
    refreshFailed = false;
    if (!snapshot) {
      setOrder(undefined);
      open = false;
      return false;
    }
    // A cached order is editable while the opening read is in flight.
    // Keep those moves and require review if their baseline has changed.
    if (!review && changed && original) {
      if (snapshot.revision === original.revision) {
        original = snapshot;
        return false;
      }
      review = "conflict";
    }
    if (review === undefined) {
      setOrder(snapshot);
      return false;
    }
    if (review === "uncertain" && sameOrder({ candidate: ids, snapshot })) {
      showSuccessToast({
        id: "project-conversation-order",
        message: m.project_order_confirmed(),
      });
      setOrder(snapshot);
      return true;
    }
    // A cached move may have reported a constraint or position for a draft
    // that has since been published. Only the new snapshot can describe it.
    error = "";
    announcement = "";
    const previous = new Set(ids);
    const current = new Set(snapshot.sources.map(({ id }) => id));
    membershipChanged =
      membershipChanged ||
      ids.length !== current.size ||
      ids.some((id) => !current.has(id));
    ids = [
      ...ids.filter((id) => current.has(id)),
      ...snapshot.sources.map(({ id }) => id).filter((id) => !previous.has(id)),
    ];
    latest = snapshot;
    return false;
  }

  async function refresh() {
    if (busy) return;
    const requestOpening = opening;
    operation = "reading";
    try {
      error = "";
      if (await readLatest()) open = false;
    } catch {
      if (alive && open && opening === requestOpening) {
        refreshFailed = true;
        error = m.project_order_reload_failed();
      }
    } finally {
      if (opening === requestOpening) operation = undefined;
    }
  }

  function recheckPendingRead() {
    if (open && needsRead && !busy && document.visibilityState === "visible")
      void refresh();
  }
</script>

<svelte:window ononline={recheckPendingRead} />
<svelte:document onvisibilitychange={recheckPendingRead} />

<Button
  variant="neutral"
  size="control"
  {disabled}
  class="max-w-full text-start"
  aria-haspopup="dialog"
  onclick={start}
>
  <span
    aria-hidden="true"
    class="icon-[lucide--chevrons-up-down] size-5 shrink-0"
  ></span>
  <span class="min-w-0 wrap-anywhere whitespace-normal"
    >{m.project_order_button()}</span
  >
</Button>

<EditorDialog
  dirty={changed}
  saveOnExit={{
    save: async () => {
      const saved = await save();
      return review ? undefined : saved;
    },
    disabled: saveBlocked || review !== undefined,
  }}
  busy={closeBlocked}
  title={m.project_order_title()}
  description={m.project_order_instructions()}
  closeLabel={m.workspace_dialog_close()}
  {dir}
  footerInset="action"
  bind:open
>
  {#if review}
    <p role="alert" class="mb-3 text-sm text-ink-light">
      {review === "uncertain"
        ? m.project_order_unconfirmed()
        : m.project_order_review()}
    </p>
  {/if}
  {#if membershipChanged}
    <p role="status" class="mb-3 text-sm text-ink-light"
      >{m.project_order_membership_changed()}</p
    >
  {/if}
  {#if !original && busy && !refreshFailed}
    <div
      role="progressbar"
      aria-label={m.project_order_title()}
      class="grid gap-2 p-1"
    >
      {#each ["w-2/3", "w-3/4", "w-1/2"] as width (width)}
        <div
          class="
            flex items-center gap-3 rounded-xl border border-sky-lighter p-4
          "
        >
          <Skeleton class="size-8 shrink-0" />
          <Skeleton class={width} />
        </div>
      {/each}
    </div>
  {/if}
  <ol class="grid min-w-0 gap-2 p-1" {@attach attachDrag}>
    {#each rows as row (row.source.id)}
      {@const id = row.source.id}
      <ProjectConversationOrderRow
        {row}
        count={ids.length}
        disabled={moveBlocked}
        savedPosition={savedPositions.get(id) === row.index + 1
          ? undefined
          : savedPositions.get(id)}
        dropState={dropBounds &&
        id !== draggedId &&
        row.index >= dropBounds.first &&
        row.index < dropBounds.end
          ? targetId === id
            ? "target"
            : "possible"
          : "normal"}
        onmove={move}
      />
    {/each}
  </ol>
  <p role="status" class="sr-only">{announcement}</p>
  {#snippet footer(requestClose)}
    <div class="grid w-full gap-3">
      {#if error || violation}<p role="alert" class="text-red-darkest"
          >{error || violation}</p
        >{/if}
      <div class="flex flex-wrap justify-end gap-2">
        <Button
          size="control"
          variant="neutral"
          disabled={closeBlocked}
          onclick={requestClose}>{m.project_create_cancel()}</Button
        >
        {#if latest}
          <Button
            size="control"
            variant="neutral"
            disabled={busy}
            onclick={() => {
              setOrder(latest);
            }}
          >
            {m.project_order_use_saved()}
          </Button>
        {/if}
        {#if needsRead && (original !== undefined || refreshFailed)}
          <Button
            size="control"
            variant="solid"
            loading={operation === "reading"}
            onclick={refresh}
          >
            {m.project_create_check_again()}
          </Button>
        {:else if !needsRead}
          <Button
            size="control"
            variant="solid"
            loading={operation === "saving"}
            disabled={saveBlocked && operation !== "saving"}
            onclick={async () => {
              if (await save()) open = false;
            }}
            >{review
              ? m.project_order_save_mine()
              : m.project_order_save()}</Button
          >
        {/if}
      </div>
    </div>
  {/snippet}
</EditorDialog>
