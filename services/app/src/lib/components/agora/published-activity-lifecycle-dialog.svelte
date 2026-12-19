<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import {
    resultsVisibilityOptions,
    type VisibilityMethod,
  } from "#lib/api/results-visibility.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";

  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    conversationSlugId,
    title,
    method,
    closing,
    onconfirm,
    onclose,
  }: {
    conversationSlugId: string;
    title: string;
    method: VisibilityMethod;
    closing: boolean;
    onconfirm: () => void;
    onclose: () => void;
  } = $props();

  const session = getProjectManagementSession();
  const id = $props.id();
  let open = $state(true);
  const visibility = createQuery(() => ({
    ...resultsVisibilityOptions({
      method,
      client: session.client,
      getUserId: () => session.userId,
      conversationSlugId,
      onSessionError: session.reportSessionError,
    }),
    refetchOnMount: "always",
  }));
  const ready = $derived(visibility.isSuccess && !visibility.isFetching);
  const notice = $derived.by(() => {
    if (
      !ready ||
      visibility.data?.kind !== "standalone" ||
      visibility.data.visibility !== "while_closed"
    )
      return;
    if (method === "gathering")
      return closing
        ? m.project_conversation_close_responses()
        : m.project_conversation_reopen_responses();
    return closing
      ? m.project_conversation_close_results()
      : m.project_conversation_reopen_results();
  });
</script>

<EditorDialog
  bind:open
  dirty={false}
  dir={getTextDirection()}
  headingRole="confirmation"
  title={closing
    ? m.project_conversation_close_title()
    : m.project_conversation_reopen_title()}
  description={title}
  closeLabel={m.workspace_dialog_close()}
  rootProps={{
    onOpenChangeComplete(next) {
      if (!next) onclose();
    },
  }}
  contentProps={{
    onOpenAutoFocus(event: Event) {
      const cancel = document.getElementById(`${id}-cancel`);
      if (cancel) {
        event.preventDefault();
        cancel.focus({ preventScroll: true });
      }
    },
  }}
>
  <div id="{id}-consequences" class="grid gap-3">
    <p>
      {closing
        ? method === "gathering"
          ? m.project_conversation_close_gathering()
          : m.project_conversation_close_description()
        : m.project_conversation_reopen_description()}
    </p>
    <ActivityReadFeedback
      query={visibility}
      pending={!ready}
      message={m.project_conversation_visibility_error()}
    />
    <div role="status" class="empty:hidden">
      {#if notice}
        <p class="flex gap-2 rounded-lg bg-sky-white p-3">
          <span
            class={[
              "mt-0.5 size-4 shrink-0",
              closing ? "icon-[lucide--eye]" : "icon-[lucide--eye-off]",
            ]}
            aria-hidden="true"
          ></span>
          {notice}
        </p>
      {/if}
    </div>
  </div>
  {#snippet footer(cancel)}
    <Button id="{id}-cancel" variant="neutral" size="control" onclick={cancel}
      >{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      size="control"
      aria-describedby="{id}-consequences"
      disabled={!ready}
      onclick={() => {
        if (!open || !ready) return;
        open = false;
        onconfirm();
      }}
    >
      {closing
        ? m.project_conversation_actions_close()
        : m.project_conversation_actions_reopen()}
    </Button>
  {/snippet}
</EditorDialog>
