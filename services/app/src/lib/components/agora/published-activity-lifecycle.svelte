<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet } from "svelte";

  import { refreshAfterActivityLifecycle } from "#lib/api/activity-report-cache.js";
  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import { changePublishedActivityLifecycle } from "#lib/api/published-activity-lifecycle.js";
  import type { VisibilityMethod } from "#lib/api/results-visibility.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    conversationSlugId,
    title,
    isClosed,
    method,
    readFresh,
    trigger,
  }: {
    conversationSlugId: string;
    title: string;
    isClosed: boolean;
    method: VisibilityMethod;
    trigger?: Snippet<[show: () => void, label: string]>;
    readFresh: () => Promise<
      { projectManagementSlugId: string; isClosed: boolean } | undefined
    >;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  let open = $state(false);
  let closing = $state(false);
  let status = $state<"review" | "saving" | "checking" | "unknown" | "failed">(
    "review",
  );
  const label = $derived(
    status === "unknown"
      ? m.project_create_check_again()
      : isClosed
        ? m.project_conversation_actions_reopen()
        : m.project_conversation_actions_close(),
  );
  let opener = $state<HTMLButtonElement | HTMLAnchorElement | null>(null);
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });

  function show() {
    // A card menu releases focus to its persistent trigger before calling us.
    if (trigger && document.activeElement instanceof HTMLButtonElement)
      opener = document.activeElement;
    if (status !== "unknown") {
      closing = !isClosed;
      status = "review";
    }
    open = true;
  }

  async function changeLifecycle(checkOnly: boolean) {
    const { userId, client } = session;
    const target = conversationSlugId;
    const desiredClosed = closing;
    if (
      !userId ||
      !client ||
      !open ||
      (checkOnly ? status !== "unknown" : status !== "review")
    )
      return;
    const active = () =>
      mounted &&
      open &&
      session.userId === userId &&
      conversationSlugId === target;
    status = checkOnly ? "checking" : "saving";
    try {
      if (!checkOnly) {
        try {
          const data = await changePublishedActivityLifecycle({
            client,
            conversationSlugId: target,
            isClosed: desiredClosed,
          });
          if (!active()) return;
          if (!data.success && data.reason === "not_allowed") {
            status = "failed";
            return;
          }
        } catch (error) {
          if (!isUncertainWrite(error)) throw error;
          if (!active()) return;
        }
      }
      status = "checking";
      checkOnly = true;
      const setup = await readFresh();
      if (setup && session.userId === userId && conversationSlugId === target)
        refreshAfterActivityLifecycle({
          cache,
          userId,
          method,
          conversationSlugId: target,
          projectManagementSlugId: setup.projectManagementSlugId,
          isClosed: setup.isClosed,
        });
      if (!active()) return;
      if (setup?.isClosed === desiredClosed) {
        open = false;
        status = "review";
      } else {
        status = "failed";
      }
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      status = checkOnly ? "unknown" : "failed";
    }
  }
</script>

{#if trigger}
  {@render trigger(show, label)}
{:else}
  <Button
    bind:ref={opener}
    variant="neutral"
    aria-haspopup="dialog"
    onclick={show}>{label}</Button
  >
{/if}

<EditorDialog
  bind:open
  dirty={false}
  busy={status === "saving" || status === "checking"}
  guardNavigation={false}
  dir={getTextDirection()}
  headingRole="confirmation"
  title={closing
    ? m.project_conversation_actions_close_confirm({ title })
    : m.project_conversation_actions_reopen_confirm({ title })}
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      if (!opener?.isConnected) return;
      event.preventDefault();
      opener.focus({ preventScroll: true });
    },
  }}
  {footer}
>
  {#if status === "failed" || status === "unknown"}
    <p role="status">{m.authoring_action_failed()}</p>
  {/if}
</EditorDialog>

{#snippet footer(close: () => void)}
  <Button variant="neutral" onclick={close}>{m.project_create_cancel()}</Button>
  {#if status === "review" || status === "saving"}
    <Button
      variant="solid"
      loading={status === "saving"}
      onclick={() => void changeLifecycle(false)}
    >
      {closing
        ? m.project_conversation_actions_close()
        : m.project_conversation_actions_reopen()}
    </Button>
  {:else if status === "unknown" || status === "checking"}
    <Button
      variant="solid"
      loading={status === "checking"}
      onclick={() => void changeLifecycle(true)}
    >
      {m.project_create_check_again()}
    </Button>
  {/if}
{/snippet}
