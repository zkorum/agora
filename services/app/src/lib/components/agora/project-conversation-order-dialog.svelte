<script lang="ts">
  import { onDestroy } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
  import {
    conversationOrderViolation,
    type ProjectConversationOrder,
  } from "$logic/agora/project-conversation-order.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import EditorDialog from "./editor-dialog.svelte";
  import { attachConversationOrderDrag } from "./project-conversation-order-drag.js";
  import { projectConversationOrderRows } from "./project-conversation-order-presentation.js";
  import ProjectConversationOrderRow from "./project-conversation-order-row.svelte";

  let {
    projectSlug,
    dir,
    disabled,
  }: { projectSlug: string; dir: "ltr" | "rtl"; disabled: boolean } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  let open = $state(false);
  let busy = $state(false);
  let conflict = $state(false);
  let error = $state("");
  let announcement = $state("");
  let sourceList = $state.raw<readonly LinkedConversationSource[]>([]);
  let original = $state.raw<ProjectConversationOrder>({ ids: [], revision: 0 });
  let ids = $state.raw<string[]>([]);
  const sources = $derived(new Map(sourceList.map((row) => [row.id, row])));
  const rows = $derived(projectConversationOrderRows({ ids, sources }));
  const changed = $derived(ids.some((id, index) => id !== original.ids[index]));
  let draggedId = $state<string>();
  let targetId = $state<string>();
  const dropBounds = $derived.by(() => {
    const id = draggedId;
    if (id === undefined) return undefined;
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

  function readOrder() {
    original = workspace.getConversationOrder(projectSlug);
    ids = original.ids;
    sourceList = workspace.getLinkedConversationSources(projectSlug);
    conflict = false;
    error = "";
    announcement = "";
  }

  function start(event: MouseEvent) {
    if (event.currentTarget instanceof HTMLButtonElement)
      event.currentTarget.focus({ preventScroll: true });
    readOrder();
    open = true;
  }

  function constraintError({
    candidate,
    rows,
  }: {
    candidate: string[];
    rows: readonly LinkedConversationSource[];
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
      busy ||
      conflict ||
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
    const violation = constraintError({ candidate: next, rows: sourceList });
    error = violation ?? "";
    if (violation) {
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
      enabled: () => !busy && !conflict,
      highlight: (drag) => {
        draggedId = drag?.draggedId;
        targetId = drag?.targetId;
      },
      drop: ({ id, targetId }) => move({ id, index: ids.indexOf(targetId) }),
    });
  }

  async function save() {
    if (busy || disabled || conflict) return false;
    if (!changed) return true;
    busy = true;
    error = "";
    try {
      const result = await workspace.saveConversationOrder({
        projectSlug,
        ids,
        expectedRevision: original.revision,
      });
      if (!alive) return false;
      if (result === "saved") {
        showSuccessToast({
          id: `project-order-${projectSlug}`,
          message: m.project_order_saved(),
        });
        return true;
      } else if (result === "conflict") {
        conflict = true;
      } else if (result === "invalid") {
        error =
          constraintError({
            candidate: ids,
            rows: workspace.getLinkedConversationSources(projectSlug),
          }) ?? "";
        conflict = true;
      } else {
        error = m.project_order_save_failed();
      }
    } catch {
      error = m.project_order_save_failed();
    } finally {
      busy = false;
    }
    return false;
  }

  async function reload() {
    if (busy) return;
    busy = true;
    try {
      if (!(await workspace.reloadConversationOrder(projectSlug))) {
        error = m.project_order_reload_failed();
        return;
      }
      readOrder();
    } catch {
      error = m.project_order_reload_failed();
    } finally {
      busy = false;
    }
  }
</script>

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
  saveOnExit={{ save, disabled: disabled || conflict }}
  {busy}
  title={m.project_order_title()}
  description={m.project_order_instructions()}
  closeLabel={m.workspace_dialog_close()}
  {dir}
  footerInset="action"
  bind:open
>
  <ol class="grid min-w-0 gap-2 p-1" {@attach attachDrag}>
    {#each rows as row (row.source.id)}
      {@const id = row.source.id}
      <ProjectConversationOrderRow
        {row}
        count={ids.length}
        disabled={busy || conflict}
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
      {#if conflict}
        <div class="grid justify-items-start gap-2">
          <p role="alert">{m.project_order_conflict()}</p>
          <Button
            size="control"
            variant="neutral"
            disabled={busy}
            onclick={reload}>{m.project_order_reload()}</Button
          >
        </div>
      {/if}
      {#if error}<p role="alert" class="text-red-darkest">{error}</p>{/if}
      <div class="flex justify-end gap-2">
        <Button
          size="control"
          variant="neutral"
          disabled={busy}
          onclick={requestClose}>{m.project_create_cancel()}</Button
        >
        <Button
          size="control"
          variant="solid"
          disabled={busy || disabled || conflict}
          onclick={async () => {
            if (await save()) open = false;
          }}>{m.project_order_save()}</Button
        >
      </div>
    </div>
  {/snippet}
</EditorDialog>
