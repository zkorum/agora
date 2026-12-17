<script lang="ts">
  import { onDestroy } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import CloseActivityRows from "./close-activity-rows.svelte";
  import {
    type ActivityChangeReviewRequest,
    createCloseActivitySelection,
  } from "./close-activity-selection.svelte.js";

  let {
    dir,
    title = m.activity_edit_review_title(),
    action = m.conversation_settings_save(),
    description,
  }: {
    dir: "ltr" | "rtl";
    title?: string;
    action?: string;
    description?: string;
  } = $props();

  const selection = createCloseActivitySelection();
  const register = getEditorRegistration();
  let request = $state.raw<
    ActivityChangeReviewRequest & {
      resolve: (ids: string[] | undefined) => void;
      unregister?: () => void;
      opener: HTMLElement | null;
    }
  >();
  let opener: HTMLElement | null = null;
  export function choose({ rows, sources }: ActivityChangeReviewRequest) {
    if (request) return Promise.resolve(undefined);
    selection.reset(sources.map(({ id }) => id));
    return new Promise<string[] | undefined>((resolve) => {
      request = {
        rows,
        sources,
        resolve,
        // Back while reviewing cancels this save, not the editor underneath.
        unregister: register?.({
          needsDecision: () => true,
          requestClose: () => {
            finish();
          },
        }),
        opener:
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null,
      };
    });
  }
  function finish(ids?: string[]) {
    if (!request) return;
    opener = request.opener;
    request.unregister?.();
    request.resolve(ids);
    request = undefined;
  }
  onDestroy(() => {
    finish();
  });
</script>

<Dialog
  bind:open={
    () => !!request,
    (open: boolean) => {
      if (!open) finish();
    }
  }
  {dir}
  {title}
  {description}
  headingRole="confirmation"
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      if (opener?.isConnected) {
        event.preventDefault();
        opener.focus({ preventScroll: true });
      }
    },
  }}
>
  {#if request}
    <div class="mt-3 grid gap-3">
      {#if request.rows.length}
        <ul
          class="
            divide-y divide-sky-lighter rounded-xl border border-sky-lighter
            bg-sky-white px-4
          "
        >
          {#each request.rows as row (row)}
            <li class="grid gap-1 py-3 wrap-anywhere">
              <span class="font-semibold">{row.label}</span>
              {#if row.detail}<span class="line-clamp-3 text-ink-light"
                  ><bdi>{row.detail}</bdi></span
                >{/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if request.sources.length}
        <fieldset class="grid min-w-0 gap-2">
          <legend class="sr-only">{m.activity_edit_review_also()}</legend>
          <CloseActivityRows sources={request.sources} {selection} />
        </fieldset>
      {/if}
    </div>
  {/if}
  {#snippet footer()}
    <Button
      variant="neutral"
      onclick={() => {
        finish();
      }}>{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      onclick={() => {
        if (request) finish(selection.ids(request.sources));
      }}>{action}</Button
    >
  {/snippet}
</Dialog>
